/**
 * Answers recorded on behalf of a Respondent (`captureIdentified`; ADR 0009)
 * through the engine's entry point: staff holding the Permission the opening area declared record a
 * scorecard taken on paper for an interviewer with no Host User; the response names the means, the
 * recorder and the note in every read; it is refused without the Permission, without a Grant for
 * the collection's classes, in a collection that declared none, and in an anonymous or confidential
 * collection.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, defineSubjectKind, deterministicId, subjectKinds } from '../../../server/kernel/ids';
import {
  type AnswerReader, type IdentityMode, admissionStatus, admissionToAnswer, admitRespondent, changeIdentityMode, collectionResponses,
  openCollection, publishQuestionnaire, responseHistory, returnResponse, saveDraftAnswers, submitAnswers, submitOnBehalf, withdrawAdmission,
} from '../../../server/kernel/questionnaire';
import { privacy } from '../../../server/kernel/questionnaire/privacy';
import { response } from '../../../server/kernel/questionnaire/schema';
import { type TestContext, createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';

const scorecardKind = subjectKinds.register(defineSubjectKind('test_scorecard'), 'test');

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });

const kit = {
  key: 'recruiting.on_behalf_kit',
  title: text('Interview kit'),
  items: [
    { id: 'communication', type: 'scale', text: text('Communicates clearly'), scale: { min: 1, max: 4 } },
    { id: 'note', type: 'text', text: text('Evidence'), required: false },
  ],
};

const id = (key: string) => deterministicId('questionnaire-on-behalf-test', key);
const interviewer = id('interviewer');
const candidate = id('candidate');
const evaluation = { kind: scorecardKind, id: id('evaluation') };

const MANAGE = 'huvela.recruiting.manage' as const;
const VIEW = 'huvela.recruiting.view' as const;
const reader: AnswerReader = { capability: VIEW, subject: { personId: interviewer } };

async function rejection(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  if (!HuvelaError.is(error)) throw new Error(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

/** A recruiter holding `huvela.recruiting.manage` and `.view` through a Grant with these classes. */
async function recruiterWith(t: TestContext, userId: string, dataClasses: Parameters<typeof grantFor>[2]['dataClasses'], legalEntityIds: Id[] | null = null) {
  const user = await t.asUser({ id: userId, name: userId }, { permissions: [MANAGE, VIEW] });
  await grantFor(t, user, { capabilities: [MANAGE, VIEW], dataClasses, legalEntityIds });
  return user;
}

/** A kit collection in `identityMode`, of class `recruitment`, with an interviewer who has no Host User admitted about one evaluation. */
async function arrange(options: { identityMode?: IdentityMode; onBehalfCapability?: typeof MANAGE | null } = {}) {
  const t = await createTestContext();
  const { versionId } = await publishQuestionnaire(t.ctx, { definition: kit });
  const identityMode = options.identityMode ?? 'identified';
  const target = await openCollection(t.ctx, {
    versionId,
    identityMode,
    dataClass: 'recruitment',
    onBehalfCapability: options.onBehalfCapability === undefined ? MANAGE : options.onBehalfCapability,
    ...(identityMode === 'anonymous' ? { protocol: 'rater_group' as const } : {}),
  });
  const admission = await admitRespondent(t.ctx, {
    collectionId: target.id,
    respondent: { personId: interviewer },
    ...(identityMode === 'anonymous' ? {} : { about: evaluation }),
  });
  return { t, target, admission, versionId };
}

describe('an answer recorded on behalf', () => {
  it('is recorded by a holder of the declared Permission, with the means, the recorder and the note, and audited', async () => {
    const { t, target, admission } = await arrange();
    expect(target.onBehalfCapability).toBe(MANAGE);
    const recruiter = await recruiterWith(t, 'user-recruiter', ['recruitment']);

    const recorded = await expectAuditEvent(t, {
      action: 'questionnaire.response.recorded_on_behalf',
      subject: { kind: 'questionnaire_response', personId: interviewer },
      actor: { kind: 'user', id: 'user-recruiter' },
      changed: [{ field: 'response.on_behalf_means', to: 'paper' }, 'response.on_behalf_note'],
    }, () => submitOnBehalf(recruiter.ctx, {
      admissionId: admission.id,
      answers: { communication: 3, note: 'Explained the line 2 retrofit' },
      means: 'paper',
      note: '  Scorecard handed in on paper after the panel  ',
    }));
    expect(recorded).toMatchObject({ admissionId: admission.id, revision: 1 });
    expect(await admissionStatus(t.ctx, { admissionId: admission.id })).toMatchObject({ state: 'answered', about: evaluation });

    const onBehalf = { means: 'paper', recordedBy: 'user-recruiter', note: 'Scorecard handed in on paper after the panel' };
    expect(await collectionResponses(recruiter.ctx, { collectionId: target.id, reader }))
      .toEqual([expect.objectContaining({ id: recorded.responseId, respondentPersonId: interviewer, about: evaluation, onBehalf, answers: { communication: 3, note: 'Explained the line 2 retrofit' } })]);
    expect(await responseHistory(recruiter.ctx, { collectionId: target.id, personId: interviewer, about: evaluation, reader }))
      .toEqual([expect.objectContaining({ revision: 1, effective: true, onBehalf })]);
    const [row] = await t.db.select().from(response).where(eq(response.id, recorded.responseId));
    expect(row).toMatchObject({ onBehalfMeans: 'paper', onBehalfRecordedBy: 'user-recruiter' });
  });

  it('is told apart from an answer the Respondent sent, and a returned one is recorded again as the next revision', async () => {
    const t = await createTestContext();
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: kit });
    const target = await openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'recruitment', onBehalfCapability: MANAGE });
    const own = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: candidate, userId: 'user-candidate' } });
    const paper = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: interviewer } });
    const self = await t.asUser({ id: 'user-candidate', name: 'Candidate' }, { permissions: ['huvela.self.use'] });
    await submitAnswers(self.ctx, { admissionId: own.id, answers: { communication: 4 } });

    const recruiter = await recruiterWith(t, 'user-recruiter', ['recruitment']);
    const first = await submitOnBehalf(recruiter.ctx, { admissionId: paper.id, answers: { communication: 1 }, means: 'phone' });
    const sent = await collectionResponses(recruiter.ctx, { collectionId: target.id, respondentPersonIds: [candidate], reader: { capability: VIEW, subject: { personId: candidate } } });
    expect(sent).toEqual([expect.objectContaining({ onBehalf: null })]);

    await returnResponse(t.ctx, { responseId: first.responseId, reason: 'The score was misheard' });
    const second = await submitOnBehalf(recruiter.ctx, { admissionId: paper.id, answers: { communication: 2 }, means: 'in_person' });
    expect(second.revision).toBe(2);
    expect((await responseHistory(recruiter.ctx, { collectionId: target.id, personId: interviewer, reader })).map(item => [item.revision, item.effective, item.onBehalf]))
      .toEqual([
        [1, false, { means: 'phone', recordedBy: 'user-recruiter', note: null }],
        [2, true, { means: 'in_person', recordedBy: 'user-recruiter', note: null }],
      ]);
  });

  it('replaces the Respondent\'s draft, which is deleted as on submission', async () => {
    const t = await createTestContext();
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: kit });
    const target = await openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'recruitment', onBehalfCapability: MANAGE });
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: candidate, userId: 'user-candidate' } });
    const self = await t.asUser({ id: 'user-candidate', name: 'Candidate' }, { permissions: ['huvela.self.use'] });
    await saveDraftAnswers(self.ctx, { admissionId: admission.id, answers: { communication: 2 }, expectedVersion: 0 });
    const recruiter = await recruiterWith(t, 'user-recruiter', ['recruitment']);
    await submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'in_person' });
    expect(await admissionToAnswer(self.ctx, { admissionId: admission.id })).toMatchObject({ state: 'answered', draft: null });
    expect(await rejection(submitAnswers(self.ctx, { admissionId: admission.id, answers: { communication: 4 } })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_answered' });
  });

  it('is named in the data-subject export of the answers', async () => {
    const { t, admission } = await arrange();
    const recruiter = await recruiterWith(t, 'user-recruiter', ['recruitment']);
    await submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper', note: 'Scanned' });
    const [, answersActivity] = privacy;
    const exported = defineQuery('test.exportOnBehalf', async ctx => answersActivity.export(ctx, interviewer));
    expect(await exported(t.ctx, {})).toEqual([
      expect.objectContaining({ item: 'communication', number: 3, onBehalfMeans: 'paper', onBehalfRecordedBy: 'user-recruiter', onBehalfNote: 'Scanned' }),
    ]);
  });
});

describe('an answer on behalf is refused', () => {
  it('without the declared Permission, and without a Grant that carries the collection\'s classes', async () => {
    const { t, admission } = await arrange();
    const viewer = await t.asUser({ id: 'user-viewer', name: 'Viewer' }, { permissions: [VIEW] });
    await grantFor(t, viewer, { capabilities: [VIEW], dataClasses: ['recruitment'] });
    expect(await rejection(submitOnBehalf(viewer.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'no_permission' });

    const reviewer = await recruiterWith(t, 'user-reviewer', ['performance', 'employment', 'directory']);
    expect(await rejection(submitOnBehalf(reviewer.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'no_access' });

    const bare = await t.asUser({ id: 'user-bare', name: 'Bare' }, { permissions: [MANAGE] });
    expect(await rejection(submitOnBehalf(bare.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'no_access' });
    expect(await admissionStatus(t.ctx, { admissionId: admission.id })).toMatchObject({ state: 'admitted' });
  });

  it('outside the Grant\'s population over the subject the area names', async () => {
    const { t, admission } = await arrange();
    const [paulista, lisboa] = await testLegalEntities(t, 2);
    const recruiter = await recruiterWith(t, 'user-recruiter', ['recruitment'], [paulista!]);
    const outside = { personId: candidate, legalEntityId: lisboa! };
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper', subject: outside })))
      .toMatchObject({ code: 'no_access' });
    const inside = { personId: candidate, legalEntityId: paulista! };
    expect(await submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper', subject: inside }))
      .toMatchObject({ revision: 1 });
  });

  it('in a collection that declared no Permission for it', async () => {
    const { t, target, admission } = await arrange({ onBehalfCapability: null });
    expect(target.onBehalfCapability).toBeNull();
    const recruiter = await recruiterWith(t, 'user-recruiter', ['recruitment']);
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.on_behalf_not_declared' });
  });

  it('in an anonymous or confidential collection, which cannot declare it', async () => {
    const t = await createTestContext();
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: kit });
    for (const identityMode of ['anonymous', 'confidential'] as const) {
      const protocol = identityMode === 'anonymous' ? { protocol: 'rater_group' as const } : {};
      expect(await rejection(openCollection(t.ctx, { versionId, identityMode, dataClass: 'employment', onBehalfCapability: MANAGE, ...protocol })))
        .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.on_behalf_identified_only' });
    }
    const { t: other, admission } = await arrange({ identityMode: 'anonymous', onBehalfCapability: null });
    const recruiter = await recruiterWith(other, 'user-recruiter', ['employment', 'recruitment']);
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.on_behalf_identified_only' });

    const { t: third, target } = await arrange();
    expect(await rejection(changeIdentityMode(third.ctx, { collectionId: target.id, identityMode: 'confidential' }, { expectedVersion: target.version })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.on_behalf_identified_only' });
  });

  it('with typed errors for the means, the note, the answers, a withdrawn admission and an answered one', async () => {
    const { t, admission, target } = await arrange();
    const recruiter = await recruiterWith(t, 'user-recruiter', ['recruitment']);
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'fax' as 'paper' })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['means'] }] } });
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper', note: 'x'.repeat(1001) })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['note'] }] } });
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 9 }, means: 'paper' })))
      .toMatchObject({ code: 'invalid_input' });
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: id('missing'), answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'not_found' });
    expect(await rejection(openCollection(t.ctx, { versionId: target.versionId, identityMode: 'identified', dataClass: 'recruitment', onBehalfCapability: 'recruiting' as typeof MANAGE })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['onBehalfCapability'] }] } });

    await submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper' });
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: admission.id, answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_answered' });

    const other = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: candidate } });
    await withdrawAdmission(t.ctx, { admissionId: other.id, reason: 'Left the panel' });
    expect(await rejection(submitOnBehalf(recruiter.ctx, { admissionId: other.id, answers: { communication: 3 }, means: 'paper' })))
      .toMatchObject({ code: 'not_found' });
  });

  it('by the database, on a response that is not identified', async () => {
    const { t, target } = await arrange({ identityMode: 'anonymous', onBehalfCapability: null });
    const insert = t.db.insert(response).values({
      organizationId: t.organization.id,
      collectionId: target.id,
      identityMode: 'anonymous',
      versionId: target.versionId,
      respondentPersonId: null,
      groupValues: {},
      onBehalfMeans: 'paper',
      onBehalfRecordedBy: 'user-recruiter',
    });
    await expect(insert).rejects.toThrow();
  });
});
