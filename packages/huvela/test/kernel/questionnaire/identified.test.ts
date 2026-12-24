/**
 * Identified Collections through the engine's entry point: drafts saved, resumed, replaced under
 * their version and disposed after 30 idle days; responses returned and resubmitted as revisions
 * with one effective; responses discarded when consent is withdrawn; unanswered admissions
 * withdrawn; the viewer's linked Person answering; typed errors and audit events.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { Duration } from '../../../server/kernel/quantities';
import {
  DRAFT_IDLE_DAYS, type IdentityMode, admissionStatus, admissionToAnswer, admitRespondent, aggregateCollection, closeCollection,
  collectionResponses, discardResponse, myAdmissions, openCollection, publishQuestionnaire, responseHistory, returnResponse,
  saveDraftAnswers, submitAnswers, withdrawAdmission,
} from '../../../server/kernel/questionnaire';
import { answer, participation, response, responseDraft, responseReturn } from '../../../server/kernel/questionnaire/schema';
import { runDue } from '../../../server/kernel/scheduler';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { type TestContext, TEST_NOW, createTestContext, expectAuditEvent, expectImmutable, grantFor, linkFor, testLegalEntities } from '../../support';

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });

const review = {
  key: 'performance.self_review',
  title: text('Self review'),
  items: [
    { id: 'delivery', type: 'scale', text: text('I delivered what was agreed'), scale: { min: 1, max: 5 } },
    { id: 'recommend', type: 'nps', text: text('Would you recommend the team?') },
    { id: 'example', type: 'text', text: text('Give an example'), required: false },
  ],
};

const person = (key: string) => deterministicId('questionnaire-identified-test', key);

async function rejection(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  if (!HuvelaError.is(error)) throw new Error(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

const readers = new WeakMap<TestContext, Promise<TestContext>>();

/** The People team's reviewer: a Grant over every Legal Entity with the classes of the review's answers and participation. */
function reviewer(t: TestContext): Promise<TestContext> {
  const found = readers.get(t) ?? (async () => {
    const user = await t.asUser({ id: 'user-reviewer', name: 'Reviewer' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, user, { capabilities: ['huvela.people.view'], dataClasses: ['performance', 'employment'] });
    return user;
  })();
  readers.set(t, found);
  return found;
}

const readerAbout = (personId: Id) => ({ capability: 'huvela.people.view' as const, subject: { personId } });

/** The responses of a collection, as the reviewer reads them. */
async function responsesOf(t: TestContext, input: { collectionId: Id; respondentPersonIds?: readonly Id[] }) {
  return collectionResponses((await reviewer(t)).ctx, { ...input, reader: readerAbout(input.respondentPersonIds?.[0] ?? person('ana')) });
}

/** A Respondent's revisions, as the reviewer reads them. */
async function historyOf(t: TestContext, input: { collectionId: Id; personId: Id }) {
  return responseHistory((await reviewer(t)).ctx, { ...input, reader: readerAbout(input.personId) });
}

interface Arranged {
  readonly t: TestContext;
  readonly ana: TestContext;
  readonly collectionId: Id;
  readonly admissionId: Id;
  readonly personId: Id;
}

/** A collection of the review in `identityMode` and an admission of Ana, who answers as `user-ana`. */
async function arrange(identityMode: IdentityMode = 'identified', options: { clock?: ReturnType<typeof manualClock> } = {}): Promise<Arranged> {
  const t = await createTestContext(options.clock ? { clock: options.clock } : {});
  const { versionId } = await publishQuestionnaire(t.ctx, { definition: review });
  const target = await openCollection(t.ctx, { versionId, identityMode, dataClass: 'performance', ...(identityMode === 'anonymous' ? { protocol: 'rater_group' as const } : {}) });
  const personId = person('ana');
  const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId, userId: 'user-ana' } });
  const ana = await t.asUser({ id: 'user-ana', name: 'Ana' }, { permissions: ['huvela.self.use'] });
  return { t, ana, collectionId: target.id, admissionId: admission.id, personId };
}

describe('drafts', () => {
  it('are saved, resumed on another device, and replaced only from the current version', async () => {
    const { t, ana, admissionId, personId } = await arrange();
    const first = await expectAuditEvent(t, { action: 'questionnaire.draft.saved', subject: { kind: 'questionnaire_admission', id: admissionId, personId } },
      () => saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 4, recommend: null }, expectedVersion: 0 }));
    expect(first).toMatchObject({ admissionId, version: 1, answers: { delivery: 4 } });

    // The same Respondent on another device resumes it.
    const phone = await t.asUser({ id: 'user-ana', name: 'Ana' }, { permissions: ['huvela.self.use'] });
    expect((await admissionToAnswer(phone.ctx, { admissionId })).draft).toMatchObject({ version: 1, answers: { delivery: 4 } });

    const second = await saveDraftAnswers(phone.ctx, { admissionId, answers: { delivery: 5, example: 'Shipped the line 2 retrofit' }, expectedVersion: 1 });
    expect(second).toMatchObject({ version: 2, answers: { delivery: 5, example: 'Shipped the line 2 retrofit' } });

    // The first device still holds version 1.
    const stale = await rejection(saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 1 }, expectedVersion: 1 }));
    expect(stale).toMatchObject({ code: 'version_conflict', details: { expected: 1, current: 2 } });
    expect((await admissionToAnswer(ana.ctx, { admissionId })).draft).toMatchObject({ version: 2, answers: { delivery: 5 } });
  });

  it('check each value against its item but require nothing, and are only the viewer\'s', async () => {
    const { t, ana, admissionId } = await arrange();
    expect(await rejection(saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 9 }, expectedVersion: 0 })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['answers', 'delivery'] }] } });
    expect(await rejection(saveDraftAnswers(ana.ctx, { admissionId, answers: { salary: 'high' }, expectedVersion: 0 })))
      .toMatchObject({ code: 'invalid_input' });
    expect(await saveDraftAnswers(ana.ctx, { admissionId, answers: {}, expectedVersion: 0 })).toMatchObject({ version: 1, answers: {} });

    const bia = await t.asUser({ id: 'user-bia', name: 'Bia' }, { permissions: ['huvela.self.use'] });
    expect(await rejection(saveDraftAnswers(bia.ctx, { admissionId, answers: {}, expectedVersion: 1 }))).toMatchObject({ code: 'not_found' });
  });

  it('are deleted when the admission is answered', async () => {
    const { t, ana, admissionId } = await arrange();
    await saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 3 }, expectedVersion: 0 });
    await submitAnswers(ana.ctx, { admissionId, answers: { delivery: 3, recommend: 8 } });
    expect(await t.db.select().from(responseDraft).where(eq(responseDraft.participationId, admissionId))).toEqual([]);
    expect(await rejection(saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 3 }, expectedVersion: 0 })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_answered' });
  });

  it('are disposed by the engine\'s due work after 30 days without a save, and kept while saved', async () => {
    const clock = manualClock(TEST_NOW);
    const { t, ana, admissionId, personId } = await arrange('identified', { clock });
    await saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 2 }, expectedVersion: 0 });

    clock.advance(Duration.hours(20 * 24));
    await runDue(t.ctx);
    await saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 3 }, expectedVersion: 1 });

    // Thirty days after the first save, but only twenty since the last one: kept.
    clock.advance(Duration.hours(15 * 24));
    await runDue(t.ctx);
    expect((await admissionToAnswer(ana.ctx, { admissionId })).draft).toMatchObject({ version: 2 });

    clock.advance(Duration.hours((DRAFT_IDLE_DAYS - 15) * 24));
    await expectAuditEvent(t, { action: 'questionnaire.draft.disposed', subject: { kind: 'questionnaire_admission', id: admissionId, personId } },
      () => runDue(t.ctx));
    expect((await admissionToAnswer(ana.ctx, { admissionId })).draft).toBeNull();
    // A new draft starts again from version 0.
    expect(await saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 4 }, expectedVersion: 0 })).toMatchObject({ version: 1 });
  });

  it('are refused in an anonymous collection, where they stay on the device, and in a closed one', async () => {
    const anonymous = await arrange('anonymous');
    expect(await rejection(saveDraftAnswers(anonymous.ana.ctx, { admissionId: anonymous.admissionId, answers: {}, expectedVersion: 0 })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.no_anonymous_drafts' });
    expect((await admissionToAnswer(anonymous.ana.ctx, { admissionId: anonymous.admissionId })).draft).toBeNull();

    const confidential = await arrange('confidential');
    expect(await saveDraftAnswers(confidential.ana.ctx, { admissionId: confidential.admissionId, answers: { delivery: 1 }, expectedVersion: 0 }))
      .toMatchObject({ version: 1 });
    await closeCollection(confidential.t.ctx, { collectionId: confidential.collectionId });
    expect(await rejection(saveDraftAnswers(confidential.ana.ctx, { admissionId: confidential.admissionId, answers: {}, expectedVersion: 1 })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.collection_closed' });
  });
});

describe('revisions', () => {
  it('a returned response is resubmitted as the next revision; both are kept and one is effective', async () => {
    const { t, ana, collectionId, admissionId, personId } = await arrange();
    await submitAnswers(ana.ctx, { admissionId, answers: { delivery: 2, recommend: 6 } });
    const [first] = await responsesOf(t, { collectionId });
    expect(first).toMatchObject({ revision: 1, answers: { delivery: 2, recommend: 6 } });

    const returned = await expectAuditEvent(t, {
      action: 'questionnaire.response.returned',
      subject: { kind: 'questionnaire_response', id: first!.id, personId },
      reason: 'Add an example, please',
    }, () => returnResponse(t.ctx, { responseId: first!.id, reason: '  Add an example, please ' }));
    expect(returned).toEqual({ responseId: first!.id, admissionId, revision: 1 });

    // Nothing effective while it waits; the Respondent sees why, with the returned answers as a draft.
    expect(await responsesOf(t, { collectionId })).toEqual([]);
    expect(await aggregateCollection(t.ctx, { collectionId })).toMatchObject({ participation: { admitted: 1, answered: 0 }, total: { responses: 0 } });
    expect((await myAdmissions(ana.ctx, {})).map(item => item.id)).toEqual([admissionId]);
    expect(await admissionToAnswer(ana.ctx, { admissionId })).toMatchObject({
      state: 'admitted',
      returned: { reason: 'Add an example, please' },
      draft: { version: 1, answers: { delivery: 2, recommend: 6 } },
    });
    expect(await rejection(returnResponse(t.ctx, { responseId: first!.id, reason: 'Again' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_returned' });

    await saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 2, recommend: 6, example: 'Covered two shifts' }, expectedVersion: 1 });
    await expectAuditEvent(t, { action: 'questionnaire.response.submitted', subject: { kind: 'questionnaire_response', personId } },
      () => submitAnswers(ana.ctx, { admissionId, answers: { delivery: 3, recommend: 6, example: 'Covered two shifts' } }));

    const [effective] = await responsesOf(t, { collectionId });
    expect(effective).toMatchObject({ revision: 2, answers: { delivery: 3, example: 'Covered two shifts' } });
    expect(await aggregateCollection(t.ctx, { collectionId })).toMatchObject({ participation: { admitted: 1, answered: 1 }, total: { responses: 1 } });
    const history = await historyOf(t, { collectionId, personId });
    expect(history).toMatchObject([
      { id: first!.id, revision: 1, effective: false, returned: { reason: 'Add an example, please' }, answers: { delivery: 2, recommend: 6 } },
      { id: effective!.id, revision: 2, effective: true, returned: null, answers: { delivery: 3 } },
    ]);
    expect(await admissionToAnswer(ana.ctx, { admissionId })).toMatchObject({ state: 'answered', returned: null, draft: null });
    await expectImmutable(t, responseReturn);
  });

  it('are returned only from an open identified collection, with a reason', async () => {
    const { t, ana, collectionId, admissionId } = await arrange();
    await submitAnswers(ana.ctx, { admissionId, answers: { delivery: 4, recommend: 9 } });
    const [stored] = await responsesOf(t, { collectionId });
    expect(await rejection(returnResponse(t.ctx, { responseId: stored!.id, reason: ' ' }))).toMatchObject({ code: 'invalid_input' });
    expect(await rejection(returnResponse(t.ctx, { responseId: person('nothing'), reason: 'Why' }))).toMatchObject({ code: 'not_found' });
    await closeCollection(t.ctx, { collectionId });
    expect(await rejection(returnResponse(t.ctx, { responseId: stored!.id, reason: 'Late' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.collection_closed' });

    const confidential = await arrange('confidential');
    await submitAnswers(confidential.ana.ctx, { admissionId: confidential.admissionId, answers: { delivery: 4, recommend: 9 } });
    const [row] = await confidential.t.db.select({ id: response.id }).from(response).where(eq(response.collectionId, confidential.collectionId));
    expect(await rejection(returnResponse(confidential.t.ctx, { responseId: row!.id, reason: 'Why' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.return_identified_only' });
    expect(await rejection(historyOf(confidential.t, { collectionId: confidential.collectionId, personId: confidential.personId })))
      .toMatchObject({ code: 'no_access' });
  });
});

describe('discarding a response', () => {
  it('deletes every revision and the draft, removes them from reads and aggregates, and withdraws the admission', async () => {
    const { t, ana, collectionId, admissionId, personId } = await arrange();
    const bia = person('bia');
    const biaAdmission = await admitRespondent(t.ctx, { collectionId, respondent: { personId: bia, userId: 'user-bia' } });
    const biaUser = await t.asUser({ id: 'user-bia', name: 'Bia' }, { permissions: ['huvela.self.use'] });
    await submitAnswers(biaUser.ctx, { admissionId: biaAdmission.id, answers: { delivery: 5, recommend: 10 } });

    await submitAnswers(ana.ctx, { admissionId, answers: { delivery: 1, recommend: 0 } });
    const [first] = await responsesOf(t, { collectionId, respondentPersonIds: [personId] });
    await returnResponse(t.ctx, { responseId: first!.id, reason: 'Check the scale' });
    await submitAnswers(ana.ctx, { admissionId, answers: { delivery: 2, recommend: 1 } });
    await closeCollection(t.ctx, { collectionId });

    const discarded = await expectAuditEvent(t, {
      action: 'questionnaire.response.discarded',
      subject: { kind: 'questionnaire_admission', id: admissionId, personId },
      reason: 'Consent withdrawn',
    }, () => discardResponse(t.ctx, { collectionId, personId, reason: 'Consent withdrawn' }));
    expect(discarded).toEqual({ admissionId, discarded: 2 });

    expect((await responsesOf(t, { collectionId })).map(entry => entry.respondentPersonId)).toEqual([bia]);
    expect(await aggregateCollection(t.ctx, { collectionId })).toMatchObject({ participation: { admitted: 1, answered: 1 }, total: { responses: 1 } });
    expect(await historyOf(t, { collectionId, personId })).toEqual([]);
    expect(await admissionStatus(t.ctx, { admissionId })).toMatchObject({ state: 'withdrawn' });
    const left = await t.db.select({ id: response.id }).from(response)
      .where(and(eq(response.collectionId, collectionId), eq(response.respondentPersonId, personId)));
    expect(left).toEqual([]);
    expect(await t.db.select().from(answer).where(eq(answer.responseId, first!.id))).toEqual([]);
    expect(await t.db.select().from(responseReturn).where(eq(responseReturn.responseId, first!.id))).toEqual([]);

    expect(await rejection(discardResponse(t.ctx, { collectionId, personId, reason: 'Again' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.admission_withdrawn' });
    expect(await rejection(admissionToAnswer(ana.ctx, { admissionId }))).toMatchObject({ code: 'not_found' });
  });

  it('deletes a draft of an unanswered admission, and is refused in an anonymous collection and for nobody admitted', async () => {
    const { t, ana, collectionId, admissionId, personId } = await arrange('confidential');
    await saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 2 }, expectedVersion: 0 });
    expect(await discardResponse(t.ctx, { collectionId, personId, reason: 'Consent withdrawn' })).toEqual({ admissionId, discarded: 0 });
    expect(await t.db.select().from(responseDraft).where(eq(responseDraft.participationId, admissionId))).toEqual([]);
    expect(await rejection(discardResponse(t.ctx, { collectionId, personId: person('nobody'), reason: 'Consent withdrawn' })))
      .toMatchObject({ code: 'not_found' });

    const anonymous = await arrange('anonymous');
    expect(await rejection(discardResponse(anonymous.t.ctx, { collectionId: anonymous.collectionId, personId: anonymous.personId, reason: 'Consent withdrawn' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.anonymous_not_per_person' });
  });
});

describe('withdrawing an admission', () => {
  it('takes back an unanswered admission, which can then not be seen or answered', async () => {
    const { t, ana, collectionId, admissionId, personId } = await arrange('anonymous');
    const withdrawn = await expectAuditEvent(t, {
      action: 'questionnaire.admission.withdrawn',
      subject: { kind: 'questionnaire_admission', id: admissionId, personId },
      reason: 'Left the review',
      changed: [{ field: 'participation.state', from: 'admitted', to: 'withdrawn' }],
    }, () => withdrawAdmission(t.ctx, { admissionId, reason: 'Left the review' }));
    expect(withdrawn).toEqual({ id: admissionId, collectionId, personId, state: 'withdrawn' });

    expect(await myAdmissions(ana.ctx, {})).toEqual([]);
    expect(await rejection(admissionToAnswer(ana.ctx, { admissionId }))).toMatchObject({ code: 'not_found' });
    expect(await rejection(submitAnswers(ana.ctx, { admissionId, answers: { delivery: 3, recommend: 5 } }))).toMatchObject({ code: 'not_found' });
    const [row] = await t.db.select({ state: participation.state }).from(participation).where(eq(participation.id, admissionId));
    expect(row).toEqual({ state: 'withdrawn' });
    expect(await rejection(withdrawAdmission(t.ctx, { admissionId, reason: 'Again' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.admission_withdrawn' });
  });

  it('deletes its draft, and is refused once answered, even after a return, and once the collection closed', async () => {
    const { t, ana, collectionId, admissionId } = await arrange();
    await saveDraftAnswers(ana.ctx, { admissionId, answers: { delivery: 2 }, expectedVersion: 0 });
    const other = await admitRespondent(t.ctx, { collectionId, respondent: { personId: person('bia'), userId: 'user-bia' } });
    await withdrawAdmission(t.ctx, { admissionId: other.id, reason: 'Moved team' });

    await submitAnswers(ana.ctx, { admissionId, answers: { delivery: 2, recommend: 3 } });
    expect(await rejection(withdrawAdmission(t.ctx, { admissionId, reason: 'Too late' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.admission_answered' });
    const [stored] = await responsesOf(t, { collectionId });
    await returnResponse(t.ctx, { responseId: stored!.id, reason: 'Redo' });
    expect(await rejection(withdrawAdmission(t.ctx, { admissionId, reason: 'Too late' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.admission_answered' });

    const late = await arrange();
    await closeCollection(late.t.ctx, { collectionId: late.collectionId });
    expect(await rejection(withdrawAdmission(late.t.ctx, { admissionId: late.admissionId, reason: 'Closed' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.collection_closed' });
    expect(await rejection(withdrawAdmission(late.t.ctx, { admissionId: person('nothing'), reason: 'Missing' }))).toMatchObject({ code: 'not_found' });
  });
});

describe('the viewer\'s linked Person', () => {
  it('answers an admission made for the Person without a Host User: draft, submission and resubmission', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const { personId } = t.people.addRelationship({ name: 'Carla Linked', legalEntityId: legalEntityId!, start: LocalDate.parse('2026-01-05') });
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: review });
    const target = await openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'performance' });
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId } });

    // Before the link, the admission is not hers (a context of its own: a refused read rolls back).
    const unlinked = await t.asUser({ id: 'user-carla', name: 'Carla' }, { permissions: ['huvela.self.use'] });
    expect(await rejection(admissionToAnswer(unlinked.ctx, { admissionId: admission.id }))).toMatchObject({ code: 'not_found' });
    const carla = await t.asUser({ id: 'user-carla', name: 'Carla' }, { permissions: ['huvela.self.use'] });
    await linkFor(t, carla, personId);

    expect((await myAdmissions(carla.ctx, {})).map(item => item.id)).toEqual([admission.id]);
    await saveDraftAnswers(carla.ctx, { admissionId: admission.id, answers: { delivery: 4 }, expectedVersion: 0 });
    await submitAnswers(carla.ctx, { admissionId: admission.id, answers: { delivery: 4, recommend: 7 } });
    const [stored] = await responsesOf(t, { collectionId: target.id });
    expect(stored).toMatchObject({ respondentPersonId: personId, revision: 1 });
    await returnResponse(t.ctx, { responseId: stored!.id, reason: 'One more detail' });
    await submitAnswers(carla.ctx, { admissionId: admission.id, answers: { delivery: 5, recommend: 7 } });
    expect(await responsesOf(t, { collectionId: target.id })).toMatchObject([{ respondentPersonId: personId, revision: 2 }]);
  });
});
