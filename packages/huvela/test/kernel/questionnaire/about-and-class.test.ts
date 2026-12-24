/**
 * About Subjects and the Collection's Data Class (ADR 0074) through the
 * engine's entry point: one Respondent admitted about two subjects and answering each, a second
 * admission about the same subject refused, revisions and discarding per subject, no subject in an
 * anonymous collection; the class declared when a collection opens, and a reader without it seeing
 * no answer.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, defineSubjectKind, deterministicId, subjectKinds } from '../../../server/kernel/ids';
import {
  type AnswerReader, type IdentityMode, admissionStatus, admissionToAnswer, admitRespondent, changeIdentityMode, collectionResponses,
  discardResponse, myAdmissions, openCollection, publishQuestionnaire, responseHistory, returnResponse, scoreResponse, submitAnswers,
} from '../../../server/kernel/questionnaire';
import { privacy } from '../../../server/kernel/questionnaire/privacy';
import { collection, response } from '../../../server/kernel/questionnaire/schema';
import { type TestContext, createTestContext, grantFor, testLegalEntities } from '../../support';

const evaluationKind = subjectKinds.register(defineSubjectKind('test_evaluation'), 'test');

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });

const kit = {
  key: 'recruiting.interview_kit',
  title: text('Interview kit'),
  items: [
    { id: 'communication', type: 'scale', text: text('Communicates clearly'), scale: { min: 1, max: 4 } },
    { id: 'recommend', type: 'nps', text: text('How strongly do you recommend hiring?') },
    { id: 'note', type: 'text', text: text('Evidence'), required: false },
  ],
};

const id = (key: string) => deterministicId('questionnaire-about-test', key);
const interviewer = id('interviewer');
const candidate = id('candidate');
const first = { kind: evaluationKind, id: id('evaluation-1') };
const second = { kind: evaluationKind, id: id('evaluation-2') };

async function rejection(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  if (!HuvelaError.is(error)) throw new Error(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

const CAPABILITY = 'huvela.recruiting.view' as const;
const reader: AnswerReader = { capability: CAPABILITY, subject: { personId: candidate } };

/** A user holding `huvela.recruiting.view` through a Grant with these classes. */
async function readerWith(t: TestContext, userId: string, dataClasses: Parameters<typeof grantFor>[2]['dataClasses'], legalEntityIds: Id[] | null = null) {
  const user = await t.asUser({ id: userId, name: userId }, { permissions: [CAPABILITY] });
  await grantFor(t, user, { capabilities: [CAPABILITY], dataClasses, legalEntityIds });
  return user;
}

/** A kit collection in `identityMode`, of class `recruitment`, with the interviewer admitted about two evaluations. */
async function arrange(identityMode: IdentityMode = 'identified') {
  const t = await createTestContext();
  const { versionId } = await publishQuestionnaire(t.ctx, { definition: kit });
  const target = await openCollection(t.ctx, { versionId, identityMode, dataClass: 'recruitment', ...(identityMode === 'anonymous' ? { protocol: 'rater_group' as const } : {}) });
  const respondent = { personId: interviewer, userId: 'user-interviewer' };
  const one = await admitRespondent(t.ctx, { collectionId: target.id, respondent, about: first });
  const two = await admitRespondent(t.ctx, { collectionId: target.id, respondent, about: second });
  const panel = await t.asUser({ id: 'user-interviewer', name: 'Interviewer' }, { permissions: ['huvela.self.use'] });
  return { t, target, one, two, panel, respondent };
}

describe('about subjects', () => {
  it('admit one Respondent about two subjects in one collection, each answered and read on its own', async () => {
    const { t, target, one, two, panel } = await arrange();
    expect(one).toMatchObject({ collectionId: target.id, personId: interviewer, about: first, state: 'admitted' });
    expect(two).toMatchObject({ about: second });
    expect((await myAdmissions(panel.ctx, {})).map(item => [item.id, item.about])).toEqual([[one.id, first], [two.id, second]]);
    expect(await admissionToAnswer(panel.ctx, { admissionId: two.id })).toMatchObject({ about: second });

    await submitAnswers(panel.ctx, { admissionId: one.id, answers: { communication: 4, recommend: 9 } });
    expect(await admissionStatus(t.ctx, { admissionId: one.id })).toMatchObject({ state: 'answered', about: first });
    expect(await admissionStatus(t.ctx, { admissionId: two.id })).toMatchObject({ state: 'admitted', about: second });
    await submitAnswers(panel.ctx, { admissionId: two.id, answers: { communication: 2, recommend: 4 } });

    const recruiter = await readerWith(t, 'user-recruiter', ['recruitment']);
    const all = await collectionResponses(recruiter.ctx, { collectionId: target.id, reader });
    expect(all.map(item => [item.about, item.answers.communication])).toEqual(expect.arrayContaining([[first, 4], [second, 2]]));
    expect(all).toHaveLength(2);
    const [scorecard] = await collectionResponses(recruiter.ctx, { collectionId: target.id, about: second, reader });
    expect(scorecard).toMatchObject({ respondentPersonId: interviewer, about: second, revision: 1, answers: { communication: 2, recommend: 4 } });
    expect(await collectionResponses(recruiter.ctx, { collectionId: target.id, about: null, reader })).toEqual([]);
    expect(await scoreResponse(recruiter.ctx, { responseId: scorecard!.id, scoring: { kind: 'enps', item: 'recommend' }, reader }))
      .toEqual({ value: -100, answered: 1, of: 1 });
  });

  it('refuse a second admission about the same subject, and keep one without a subject apart', async () => {
    const { t, target, respondent } = await arrange();
    expect(await rejection(admitRespondent(t.ctx, { collectionId: target.id, respondent, about: { kind: evaluationKind, id: first.id } })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_admitted' });
    const plain = await admitRespondent(t.ctx, { collectionId: target.id, respondent });
    expect(plain.about).toBeNull();
    expect(await rejection(admitRespondent(t.ctx, { collectionId: target.id, respondent, about: null })))
      .toMatchObject({ i18nKey: 'huvela.questionnaire.errors.already_admitted' });
    // Another interviewer about the same evaluation is another admission.
    expect(await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: id('second-interviewer') }, about: first }))
      .toMatchObject({ about: first });
  });

  it('take only a registered subject kind and an id', async () => {
    const { t, target, respondent } = await arrange();
    expect(await rejection(admitRespondent(t.ctx, { collectionId: target.id, respondent, about: { kind: defineSubjectKind('test_unregistered'), id: id('x') } })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['about', 'kind'] }] } });
    expect(await rejection(admitRespondent(t.ctx, { collectionId: target.id, respondent, about: { kind: evaluationKind, id: 'not-an-id' as Id } })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['about', 'id'] }] } });
  });

  it('are never part of an anonymous collection', async () => {
    const t = await createTestContext();
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: kit });
    const pooled = await openCollection(t.ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'employment' });
    expect(await rejection(admitRespondent(t.ctx, { collectionId: pooled.id, respondent: { personId: interviewer }, about: first })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.anonymous_about' });

    const { t: other, target } = await arrange();
    expect(await rejection(changeIdentityMode(other.ctx, { collectionId: target.id, identityMode: 'anonymous', protocol: 'rater_group' }, { expectedVersion: target.version })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.anonymous_about' });
    expect(await changeIdentityMode(other.ctx, { collectionId: target.id, identityMode: 'confidential' }, { expectedVersion: target.version }))
      .toMatchObject({ identityMode: 'confidential' });
  });

  it('keep revisions and discarding per subject', async () => {
    const { t, target, one, two, panel } = await arrange();
    await submitAnswers(panel.ctx, { admissionId: one.id, answers: { communication: 1, recommend: 3 } });
    await submitAnswers(panel.ctx, { admissionId: two.id, answers: { communication: 3, recommend: 8 } });
    const recruiter = await readerWith(t, 'user-recruiter', ['recruitment']);
    const [returned] = await collectionResponses(recruiter.ctx, { collectionId: target.id, about: first, reader });
    await returnResponse(t.ctx, { responseId: returned!.id, reason: 'Add the evidence' });
    expect(await admissionToAnswer(panel.ctx, { admissionId: one.id })).toMatchObject({ state: 'admitted', returned: { reason: 'Add the evidence' } });
    expect(await admissionToAnswer(panel.ctx, { admissionId: two.id })).toMatchObject({ state: 'answered', returned: null });
    await submitAnswers(panel.ctx, { admissionId: one.id, answers: { communication: 2, recommend: 3, note: 'Explained the line 2 retrofit' } });

    const history = await responseHistory(recruiter.ctx, { collectionId: target.id, personId: interviewer, about: first, reader });
    expect(history.map(item => [item.revision, item.effective])).toEqual([[1, false], [2, true]]);
    expect((await responseHistory(recruiter.ctx, { collectionId: target.id, personId: interviewer, about: second, reader })).map(item => item.revision))
      .toEqual([1]);
    expect(await responseHistory(recruiter.ctx, { collectionId: target.id, personId: interviewer, reader })).toEqual([]);

    expect(await discardResponse(t.ctx, { collectionId: target.id, personId: interviewer, about: first, reason: 'Consent withdrawn' }))
      .toEqual({ admissionId: one.id, discarded: 2 });
    expect((await collectionResponses(recruiter.ctx, { collectionId: target.id, reader })).map(item => item.about)).toEqual([second]);
    expect(await admissionStatus(t.ctx, { admissionId: two.id })).toMatchObject({ state: 'answered' });
    expect(await rejection(discardResponse(t.ctx, { collectionId: target.id, personId: interviewer, reason: 'No subject' })))
      .toMatchObject({ code: 'not_found' });
  });

  it('are stored on the response, and the database refuses one on an anonymous response', async () => {
    const { t, target, one, panel } = await arrange();
    await submitAnswers(panel.ctx, { admissionId: one.id, answers: { communication: 4, recommend: 10 } });
    const [row] = await t.db.select().from(response).where(eq(response.collectionId, target.id));
    expect(row).toMatchObject({ aboutKind: 'test_evaluation', aboutId: first.id });

    const pooled = await createTestContext();
    const { versionId } = await publishQuestionnaire(pooled.ctx, { definition: kit });
    const anonymous = await openCollection(pooled.ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'employment' });
    const insert = pooled.db.insert(response).values({
      organizationId: pooled.organization.id,
      collectionId: anonymous.id,
      identityMode: 'anonymous',
      versionId,
      respondentPersonId: null,
      groupValues: {},
      aboutKind: evaluationKind,
      aboutId: first.id,
    });
    await expect(insert).rejects.toThrow();
  });
});

describe('the Data Class of a collection', () => {
  it('is declared when it opens, for its answers and its participation', async () => {
    const { t, target } = await arrange();
    expect(target).toMatchObject({ dataClass: 'recruitment', participationClass: 'recruitment' });
    const [row] = await t.db.select({ answerClass: collection.answerClass, participationClass: collection.participationClass })
      .from(collection).where(eq(collection.id, target.id));
    expect(row).toEqual({ answerClass: 'recruitment', participationClass: 'recruitment' });
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: { ...kit, key: 'recruiting.other_kit' } });
    expect(await rejection(openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'gossip' as 'recruitment' })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['dataClass'] }] } });
  });

  it('opens the answers to a reader whose Grant carries it, and to nobody whose Grant does not', async () => {
    const { t, target, one, panel } = await arrange();
    await submitAnswers(panel.ctx, { admissionId: one.id, answers: { communication: 3, recommend: 7 } });

    const recruiter = await readerWith(t, 'user-recruiter', ['recruitment']);
    const [scorecard] = await collectionResponses(recruiter.ctx, { collectionId: target.id, reader });
    expect(scorecard).toMatchObject({ about: first, answers: { communication: 3 } });

    // A review reader: every class a performance review has, but not `recruitment`.
    const reviewer = await readerWith(t, 'user-reviewer', ['performance', 'employment', 'directory']);
    expect(await collectionResponses(reviewer.ctx, { collectionId: target.id, reader })).toEqual([]);
    expect(await responseHistory(reviewer.ctx, { collectionId: target.id, personId: interviewer, about: first, reader })).toEqual([]);
    expect(await rejection(scoreResponse(reviewer.ctx, { responseId: scorecard!.id, scoring: { kind: 'enps', item: 'recommend' }, reader })))
      .toMatchObject({ code: 'not_found' });

    // The Permission alone opens nothing; without it the read is refused.
    const bare = await t.asUser({ id: 'user-bare', name: 'Bare' }, { permissions: [CAPABILITY] });
    expect(await collectionResponses(bare.ctx, { collectionId: target.id, reader })).toEqual([]);
    const outsider = await t.asUser({ id: 'user-outsider', name: 'Outsider' }, { permissions: ['huvela.self.use'] });
    expect(await rejection(collectionResponses(outsider.ctx, { collectionId: target.id, reader }))).toMatchObject({ code: 'no_permission' });
  });

  it('is read within the Grant\'s population over the subject the area names', async () => {
    const { t, target, one, panel } = await arrange();
    await submitAnswers(panel.ctx, { admissionId: one.id, answers: { communication: 3, recommend: 7 } });
    const [paulista, lisboa] = await testLegalEntities(t, 2);
    const recruiter = await readerWith(t, 'user-recruiter', ['recruitment'], [paulista!]);
    const inside = { capability: CAPABILITY, subject: { personId: candidate, legalEntityId: paulista! } };
    const outside = { capability: CAPABILITY, subject: { personId: candidate, legalEntityId: lisboa! } };
    expect(await collectionResponses(recruiter.ctx, { collectionId: target.id, reader: inside })).toHaveLength(1);
    expect(await collectionResponses(recruiter.ctx, { collectionId: target.id, reader: outside })).toEqual([]);
  });

  it('is named in the data-subject export of answers and participation', async () => {
    const { t, one, panel } = await arrange();
    await submitAnswers(panel.ctx, { admissionId: one.id, answers: { communication: 3, recommend: 7 } });
    const [participationActivity, answersActivity] = privacy;
    const exported = defineQuery('test.exportQuestionnaire', async ctx => ({
      participation: await participationActivity.export(ctx, interviewer),
      answers: await answersActivity.export(ctx, interviewer),
    }));
    const { participation, answers } = await exported(t.ctx, {});
    expect(participation).toEqual(expect.arrayContaining([
      expect.objectContaining({ dataClass: 'recruitment', aboutKind: 'test_evaluation', aboutId: first.id, state: 'answered' }),
      expect.objectContaining({ dataClass: 'recruitment', aboutId: second.id, state: 'admitted' }),
    ]));
    expect(answers).toEqual(expect.arrayContaining([
      expect.objectContaining({ dataClass: 'recruitment', aboutId: first.id, item: 'communication', number: 3 }),
    ]));
  });
});
