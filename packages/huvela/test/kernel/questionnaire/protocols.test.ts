/**
 * The two anonymous protocols (ADR 0171, ADR 0130) through the engine's entry
 * point: the per-family Organization minimum, kept as dated rows; a `survey` that seals its answers
 * in a buffer, keeps no response rows, releases once at close through the `disclosure` kernel and
 * refuses every other read; a `rater_group` whose answered status is readable and whose answered
 * raters cannot be removed; reminders that return only a count; and the disposal of a survey left
 * open for 24 months.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { type NotificationType, defineNotificationType, registerNotificationType } from '../../../server/kernel/notifications';
import { notification } from '../../../server/kernel/notifications/schema';
import { Duration } from '../../../server/kernel/quantities';
import {
  type AnswerValue, type CollectionView, type ReleasePlanInput, admissionStatus, admissionToAnswer, admitRespondent, aggregateCollection, closeCollection,
  discardResponse, notifyUnanswered, openCollection, organizationMinimum, publishQuestionnaire, readRelease, reviewableTexts, setOrganizationMinimum,
  submitAnswers, withdrawAdmission,
} from '../../../server/kernel/questionnaire';
import {
  answer, collection, participation, questionnaireBuffer, questionnaireMinimum, questionnaireRelease, questionnaireText, response,
} from '../../../server/kernel/questionnaire/schema';
import { runDue } from '../../../server/kernel/scheduler';
import { manualClock } from '../../../server/kernel/time';
import { type TestContext, TEST_NOW, auditEventsOf, createTestContext, expectAuditEvent, expectImmutable } from '../../support';

const text = (en: string) => ({ 'pt-br': en, en, 'es': en });

const pulse = {
  key: 'climate.pulse',
  title: text('Pulse'),
  items: [
    { id: 'workload', type: 'scale', text: text('My workload is manageable'), scale: { min: 1, max: 5 } },
    { id: 'recommend', type: 'nps', text: text('Would you recommend us?') },
    { id: 'comment', type: 'text', text: text('Anything else?'), required: false },
  ],
};

const FAVOURABILITY = { 1: 'unfavourable', 2: 'unfavourable', 3: 'neutral', 4: 'favourable', 5: 'favourable' };

const person = (key: string) => deterministicId('questionnaire-protocols-test', key);

const reminder = defineNotificationType({
  key: 'questionnaire-test.reminder',
  labelKey: 'huvela.questionnaire-test.reminder.label',
  titleKey: 'huvela.questionnaire-test.reminder.title',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
});
registerNotificationType(reminder as NotificationType);

async function rejection(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  if (!HuvelaError.is(error)) throw new Error(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

async function publish(t: TestContext, definition: object = pulse): Promise<Id> {
  return (await publishQuestionnaire(t.ctx, { definition })).versionId;
}

async function openSurvey(t: TestContext, release: ReleasePlanInput = {}, options: { minGroupSize?: number } = {}): Promise<CollectionView> {
  return openCollection(t.ctx, {
    versionId: await publish(t),
    identityMode: 'anonymous',
    protocol: 'survey',
    dataClass: 'employment',
    dimensions: ['unit'],
    release: { views: [{ key: 'by_unit', groupBy: ['unit'] }], bands: { workload: FAVOURABILITY }, ...release },
    ...options,
  });
}

interface Answerer {
  readonly key: string;
  readonly unit?: string;
  readonly answers?: Record<string, AnswerValue>;
}

/** Admits each Respondent with their own Host User; those with answers answer. */
async function admitAndAnswer(t: TestContext, target: CollectionView, people: readonly Answerer[]) {
  const admissions: { key: string; personId: Id; admissionId: Id }[] = [];
  for (const entry of people) {
    const personId = person(entry.key);
    const userId = `user-${entry.key}`;
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId, userId }, group: entry.unit ? { unit: entry.unit } : {} });
    if (entry.answers) {
      const respondent = await t.asUser({ id: userId, name: entry.key }, { permissions: ['huvela.self.use'] });
      await submitAnswers(respondent.ctx, { admissionId: admission.id, answers: entry.answers });
    }
    admissions.push({ key: entry.key, personId, admissionId: admission.id });
  }
  return admissions;
}

const unit = (name: string, count: number, comments: readonly string[] = []): Answerer[] => Array.from({ length: count }, (_, i) => ({
  key: `${name}${i}`,
  unit: name,
  answers: { workload: 1 + ((i * 2) % 5), recommend: (i * 3) % 11, ...(comments[i] ? { comment: comments[i] } : {}) },
}));

describe('the Organization minimum of each family', () => {
  it('defaults to 5 for surveys and 3 for rater groups, and a caller may only raise it', async () => {
    const t = await createTestContext();
    const versionId = await publish(t);
    expect(await openSurvey(t)).toMatchObject({ protocol: 'survey', minGroupSize: 5 });
    expect(await openSurvey(t, {}, { minGroupSize: 3 })).toMatchObject({ minGroupSize: 5 });
    expect(await openSurvey(t, {}, { minGroupSize: 10 })).toMatchObject({ minGroupSize: 10 });
    expect(await openCollection(t.ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'performance' }))
      .toMatchObject({ protocol: 'rater_group', minGroupSize: 3, releasePlan: null });
    expect(await rejection(openCollection(t.ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'performance', minGroupSize: 2 })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.min_group_size' });
  });

  it('is a dated setting: raised under its Permission, applied to collections opened afterwards only, and never to the other family', async () => {
    const t = await createTestContext();
    const before = await openSurvey(t);
    const admin = await t.asUser({ id: 'user-admin', name: 'Admin' }, { permissions: ['huvela.questionnaire.configure'] });
    const raised = await expectAuditEvent(t, {
      action: 'questionnaire.minimum.raised',
      subject: { kind: 'questionnaire_minimum' },
      reason: 'Works council agreement',
      changed: [{ field: 'questionnaire_minimum.min_group_size', from: 5, to: 7 }],
    }, () => setOrganizationMinimum(admin.ctx, { family: 'survey', minGroupSize: 7, reason: 'Works council agreement' }));
    expect(raised).toMatchObject({ family: 'survey', minGroupSize: 7, effectiveFrom: TEST_NOW, reason: 'Works council agreement', setBy: 'user-admin' });

    expect(await organizationMinimum(t.ctx, { family: 'survey' })).toMatchObject({ minGroupSize: 7 });
    expect(await organizationMinimum(t.ctx, { family: 'rater_group' })).toMatchObject({ minGroupSize: 3, effectiveFrom: null });
    expect(await openSurvey(t)).toMatchObject({ minGroupSize: 7 });
    expect((await t.db.select().from(collection).where(eq(collection.id, before.id)))[0]).toMatchObject({ minGroupSize: 5 });
    const raters = await openCollection(t.ctx, { versionId: await publish(t), identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'performance' });
    expect(raters.minGroupSize).toBe(3);
    await expectImmutable(t, questionnaireMinimum);
  });

  it('is lowered only under its own Permission, with a reason, and never below 3', async () => {
    const t = await createTestContext();
    const admin = await t.asUser({ id: 'user-admin', name: 'Admin' }, { permissions: ['huvela.questionnaire.configure'] });
    await setOrganizationMinimum(admin.ctx, { family: 'survey', minGroupSize: 8, reason: 'Policy' });
    expect(await rejection(setOrganizationMinimum(admin.ctx, { family: 'survey', minGroupSize: 6, reason: 'Too strict' })))
      .toMatchObject({ code: 'no_permission', params: { permission: 'huvela.questionnaire.minimum_lower' } });
    const officer = await t.asUser({ id: 'user-officer', name: 'Privacy officer' }, { permissions: ['huvela.questionnaire.minimum_lower'] });
    expect(await rejection(setOrganizationMinimum(officer.ctx, { family: 'survey', minGroupSize: 2, reason: 'Small teams' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.min_group_size' });
    expect(await rejection(setOrganizationMinimum(officer.ctx, { family: 'survey', minGroupSize: 6, reason: ' ' }))).toMatchObject({ code: 'invalid_input' });
    expect(await rejection(setOrganizationMinimum(officer.ctx, { family: 'rater_group', minGroupSize: 3, reason: 'Same' })))
      .toMatchObject({ i18nKey: 'huvela.questionnaire.errors.minimum_unchanged' });
    await expectAuditEvent(t, { action: 'questionnaire.minimum.lowered', reason: 'Too strict' },
      () => setOrganizationMinimum(officer.ctx, { family: 'survey', minGroupSize: 6, reason: 'Too strict' }));
    expect(await openSurvey(t)).toMatchObject({ minGroupSize: 6 });
    expect(await rejection(setOrganizationMinimum(officer.ctx, { family: 'survey', minGroupSize: 9, reason: 'Back up' })))
      .toMatchObject({ code: 'no_permission', params: { permission: 'huvela.questionnaire.configure' } });
  });
});

describe('opening an anonymous collection', () => {
  it('needs a protocol, which no other identity mode takes', async () => {
    const t = await createTestContext();
    const versionId = await publish(t);
    expect(await rejection(openCollection(t.ctx, { versionId, identityMode: 'anonymous', dataClass: 'employment' })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['protocol'] }] } });
    expect(await rejection(openCollection(t.ctx, { versionId, identityMode: 'identified', protocol: 'survey', dataClass: 'employment' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.protocol_anonymous_only' });
    expect(await rejection(openCollection(t.ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'performance', release: {} })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['release'] }] } });
    expect(await openCollection(t.ctx, { versionId, identityMode: 'identified', dataClass: 'employment' })).toMatchObject({ protocol: null, minGroupSize: 5, releasePlan: null });
  });

  it('as a survey freezes its Release Plan and refuses Item Conditions, item types a Release cannot carry, and shapes it cannot protect', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t, { detailMinimum: 12, expectedGroups: [{ group: { unit: 'A' }, admitted: 8 }] });
    expect(survey.releasePlan).toMatchObject({
      dimensions: [{ code: 'unit' }], views: [{ key: 'by_unit', groupBy: ['unit'] }], detailMinimum: 12, commentMinimum: 10,
      expectedGroups: [{ group: { unit: 'A' }, admitted: 8 }],
    });

    const conditioned = await publish(t, {
      key: 'climate.conditioned',
      title: text('Conditioned'),
      items: [
        { id: 'manager', type: 'yes_no', text: text('Do you have a manager?') },
        { id: 'support', type: 'scale', text: text('My manager supports me'), scale: { min: 1, max: 5 }, showIf: { item: 'manager', anyOf: ['yes'] } },
      ],
    });
    expect(await rejection(openCollection(t.ctx, { versionId: conditioned, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.survey_conditions', params: { items: 'support' } });
    // The same version serves an identified form, where conditions belong.
    expect(await openCollection(t.ctx, { versionId: conditioned, identityMode: 'identified', dataClass: 'employment' })).toMatchObject({ identityMode: 'identified' });

    const dated = await publish(t, { key: 'climate.dated', title: text('Dated'), items: [{ id: 'start', type: 'date', text: text('When did you start?') }] });
    expect(await rejection(openCollection(t.ctx, { versionId: dated, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment' })))
      .toMatchObject({ i18nKey: 'huvela.questionnaire.errors.survey_item_types' });

    const pair = await rejection(openCollection(t.ctx, {
      versionId: await publish(t), identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment', dimensions: ['unit', 'shift'],
      release: { views: [{ key: 'pair', groupBy: ['unit', 'shift'] }] },
    }));
    expect(pair).toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.questionnaire.errors.release_plan_invalid', details: { issues: [{ path: ['release', 'views', 0, 'groupBy'] }] } });
  });

  it('as a survey admits only group values of its expected groups', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t, { expectedGroups: [{ group: { unit: 'A' }, admitted: 8 }, { group: { unit: 'B' }, admitted: 6 }] });
    await admitRespondent(t.ctx, { collectionId: survey.id, respondent: { personId: person('ana') }, group: { unit: 'A' } });
    expect(await rejection(admitRespondent(t.ctx, { collectionId: survey.id, respondent: { personId: person('bia') }, group: { unit: 'Z' } })))
      .toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['group'] }] } });
  });
});

describe('a survey', () => {
  it('seals each answer in its buffer with no Person, admission or time, and keeps no response row', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t);
    const [ana] = await admitAndAnswer(t, survey, [{ key: 'ana', unit: 'A', answers: { workload: 4, recommend: 9, comment: 'More breaks' } }]);
    const events = (await auditEventsOf(t)).filter(event => event.action === 'questionnaire.admission.answered');
    expect(events.map(event => event.subject.id)).toEqual([ana!.admissionId]);

    expect(await t.db.select().from(response).where(eq(response.collectionId, survey.id))).toEqual([]);
    expect(await t.db.select().from(answer).where(eq(answer.organizationId, t.organization.id))).toEqual([]);
    const sealed = await t.db.select().from(questionnaireBuffer).where(eq(questionnaireBuffer.collectionId, survey.id));
    expect(sealed).toHaveLength(1);
    expect(Object.keys(sealed[0]!).sort()).toEqual(['answers', 'collectionId', 'createdAt', 'groupValues', 'id', 'organizationId']);
    // Every row carries the day the collection opened, the same for all.
    const [opened] = await t.db.select({ createdAt: collection.createdAt }).from(collection).where(eq(collection.id, survey.id));
    expect(sealed[0]).toMatchObject({ groupValues: { unit: 'A' }, createdAt: `${opened!.createdAt.slice(0, 10)}T00:00:00.000Z` });
    expect(JSON.stringify(sealed)).not.toContain(ana!.personId);
    expect(JSON.stringify(sealed)).not.toContain(ana!.admissionId);
    expect((await t.db.select().from(participation).where(eq(participation.id, ana!.admissionId)))[0]).toMatchObject({ state: 'answered', groupValues: null });
  });

  it('shows the promise of its protocol before the questions: the survey and its minimum', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t);
    const [ana] = await admitAndAnswer(t, survey, [{ key: 'ana', unit: 'A' }]);
    const respondent = await t.asUser({ id: 'user-ana', name: 'Ana' }, { permissions: ['huvela.self.use'] });
    expect(await admissionToAnswer(respondent.ctx, { admissionId: ana!.admissionId })).toMatchObject({ identityMode: 'anonymous', protocol: 'survey', minGroupSize: 5, draft: null });
  });

  it('refuses aggregates, an admission\'s status and its Release before it closes', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t);
    const [ana] = await admitAndAnswer(t, survey, [{ key: 'ana', unit: 'A', answers: { workload: 4, recommend: 9 } }]);
    expect(await rejection(aggregateCollection(t.ctx, { collectionId: survey.id }))).toMatchObject({ i18nKey: 'huvela.questionnaire.errors.survey_release_only' });
    expect(await rejection(admissionStatus(t.ctx, { admissionId: ana!.admissionId }))).toMatchObject({ i18nKey: 'huvela.questionnaire.errors.admission_status_survey' });
    expect(await rejection(readRelease(t.ctx, { collectionId: survey.id, view: 'total' }))).toMatchObject({ i18nKey: 'huvela.questionnaire.errors.results_after_close' });
    expect(await rejection(reviewableTexts(t.ctx, { collectionId: survey.id, item: 'comment' }))).toMatchObject({ i18nKey: 'huvela.questionnaire.errors.results_after_close' });
  });

  it('releases once at close from its buffer, through the joint rule, deletes the buffer and keeps the comments above the comment minimum', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t, { commentMinimum: 3 });
    // Units A, B and C of six and D of one: D is hidden, and A as its complement.
    await admitAndAnswer(t, survey, [
      ...unit('A', 6, ['Mais pausas', 'Ferramentas melhores']),
      ...unit('B', 6, ['Ônibus mais cedo']),
      ...unit('C', 6),
      ...unit('D', 1),
      { key: 'late', unit: 'C' },
    ]);

    const closed = await expectAuditEvent(t, {
      action: 'questionnaire.collection.closed',
      changed: [{ field: 'collection.state', from: 'open', to: 'closed' }, { field: 'questionnaire_release.outcome', to: 'released' }],
    }, () => closeCollection(t.ctx, { collectionId: survey.id }, { expectedVersion: survey.version }));
    expect(closed.state).toBe('closed');
    expect(await t.db.select().from(questionnaireBuffer).where(eq(questionnaireBuffer.collectionId, survey.id))).toEqual([]);
    expect(await t.db.select().from(response).where(eq(response.collectionId, survey.id))).toEqual([]);

    const total = await readRelease(t.ctx, { collectionId: survey.id, view: 'total' });
    expect(total).toMatchObject({ outcome: 'released', viewOutcome: 'released', insufficient: null, algorithm: 'questionnaire.release.v1+disclosure.joint.v1' });
    expect(total.cells).toEqual([expect.objectContaining({ decision: 'shown', admitted: 20, answered: { exact: 19 } })]);
    expect(total.cells[0]!.items.workload).toMatchObject({ decision: 'shown', answered: { from: 10, below: 20 } });

    const byUnit = await readRelease(t.ctx, { collectionId: survey.id, view: 'by_unit' });
    expect(byUnit.viewOutcome).toBe('released');
    expect(byUnit.cells.map(cell => [cell.group.unit, cell.decision])).toEqual([['A', 'hidden'], ['B', 'shown'], ['C', 'shown'], ['D', 'hidden']]);
    expect(byUnit.cells.find(cell => cell.group.unit === 'B')!.items.workload).toMatchObject({ decision: 'band_only' });

    const comments = await reviewableTexts(t.ctx, { collectionId: survey.id, item: 'comment' });
    expect(comments.map(comment => comment.text)).toEqual(['Ferramentas melhores', 'Mais pausas', 'Ônibus mais cedo']);
    expect(Object.keys(comments[0]!).sort()).toEqual(['ref', 'text']);
    expect(await reviewableTexts(t.ctx, { collectionId: survey.id, item: 'workload' })).toEqual([]);

    expect(await rejection(closeCollection(t.ctx, { collectionId: survey.id }))).toMatchObject({ i18nKey: 'huvela.questionnaire.errors.collection_closed' });
    expect(await t.db.select().from(questionnaireRelease).where(eq(questionnaireRelease.collectionId, survey.id))).toHaveLength(1);
    await expectImmutable(t, questionnaireRelease);
    await expectImmutable(t, questionnaireText);
  });

  it('stores a digest of its input: the same answers give the same digest, whatever their random ids', async () => {
    const t = await createTestContext();
    const digests: string[] = [];
    for (const round of ['first', 'second']) {
      const survey = await openSurvey(t);
      await admitAndAnswer(t, survey, unit('A', 5).map(entry => ({ ...entry, key: `${round}-${entry.key}` })));
      await closeCollection(t.ctx, { collectionId: survey.id });
      digests.push((await readRelease(t.ctx, { collectionId: survey.id, view: 'total' })).digest);
    }
    expect(digests[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(digests[1]).toBe(digests[0]);
  });

  it('closes below its minimum as insufficient: nothing released, the buffer deleted, no comment kept', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t, { commentMinimum: 3 });
    await admitAndAnswer(t, survey, unit('A', 4, ['One', 'Two', 'Three']));
    await expectAuditEvent(t, { action: 'questionnaire.collection.closed', changed: ['collection.state', { field: 'questionnaire_release.outcome', to: 'insufficient' }] },
      () => closeCollection(t.ctx, { collectionId: survey.id }));
    expect(await readRelease(t.ctx, { collectionId: survey.id, view: 'by_unit' }))
      .toMatchObject({ outcome: 'insufficient', viewOutcome: 'insufficient', insufficient: 'below_minimum', cells: [], texts: [{ item: 'comment', available: false }] });
    expect(await t.db.select().from(questionnaireBuffer).where(eq(questionnaireBuffer.collectionId, survey.id))).toEqual([]);
    expect(await reviewableTexts(t.ctx, { collectionId: survey.id, item: 'comment' })).toEqual([]);
    expect(await rejection(readRelease(t.ctx, { collectionId: survey.id, view: 'by_shift' }))).toMatchObject({ code: 'not_found' });
  });

  it('is closed as insufficient by the engine 24 months after opening, its buffer disposed unread', async () => {
    const clock = manualClock(TEST_NOW);
    const t = await createTestContext({ clock });
    const survey = await openSurvey(t);
    await admitAndAnswer(t, survey, unit('A', 6));
    clock.advance(Duration.hours(700 * 24));
    await runDue(t.ctx);
    expect((await t.db.select().from(collection).where(eq(collection.id, survey.id)))[0]).toMatchObject({ state: 'open' });

    clock.advance(Duration.hours(40 * 24));
    await expectAuditEvent(t, { action: 'questionnaire.collection.expired', subject: { kind: 'questionnaire_collection', id: survey.id } }, () => runDue(t.ctx));
    expect(await t.db.select().from(questionnaireBuffer).where(eq(questionnaireBuffer.collectionId, survey.id))).toEqual([]);
    expect(await readRelease(t.ctx, { collectionId: survey.id, view: 'total' })).toMatchObject({ outcome: 'insufficient', insufficient: 'expired', cells: [] });
  });

  it('reminds the Respondents who have not answered and tells the area only how many', async () => {
    const t = await createTestContext();
    const survey = await openSurvey(t);
    const [, bia, carla] = await admitAndAnswer(t, survey, [
      { key: 'ana', unit: 'A', answers: { workload: 4, recommend: 9 } },
      { key: 'bia', unit: 'A' },
      { key: 'carla', unit: 'B' },
    ]);
    await withdrawAdmission(t.ctx, { admissionId: carla!.admissionId, reason: 'Left the company' });
    const sent = await expectAuditEvent(t, { action: 'questionnaire.collection.reminded', subject: { kind: 'questionnaire_collection', id: survey.id } },
      () => notifyUnanswered(t.ctx, { collectionId: survey.id, notification: { type: reminder, key: 'first-reminder' } }));
    expect(sent).toEqual({ reminded: 1 });
    expect((await t.db.select().from(notification).where(eq(notification.organizationId, t.organization.id))).map(row => row.recipientUserId)).toEqual([`user-${bia!.key}`]);
    // The same reminder key reminds nobody twice.
    await notifyUnanswered(t.ctx, { collectionId: survey.id, notification: { type: reminder, key: 'first-reminder' } });
    expect(await t.db.select().from(notification).where(eq(notification.organizationId, t.organization.id))).toHaveLength(1);
  });
});

describe('a rater group', () => {
  async function arrangeRaters() {
    const t = await createTestContext();
    const raters = await openCollection(t.ctx, { versionId: await publish(t), identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'performance', dimensions: ['relation'] });
    const admitted = await admitAndAnswer(t, raters, [
      ...Array.from({ length: 3 }, (_, i) => ({ key: `peer${i}`, answers: { workload: 2 + i, recommend: 7 + i } })),
      { key: 'quiet' },
    ]);
    return { t, raters, admitted };
  }

  it('says whether each admission answered, never with its response, and gives results only after close', async () => {
    const { t, raters, admitted } = await arrangeRaters();
    expect(await admissionStatus(t.ctx, { admissionId: admitted[0]!.admissionId })).toEqual({
      id: admitted[0]!.admissionId, collectionId: raters.id, personId: admitted[0]!.personId, about: null, state: 'answered', collectionState: 'open',
    });
    expect(await admissionStatus(t.ctx, { admissionId: admitted[3]!.admissionId })).toMatchObject({ state: 'admitted' });
    expect(await rejection(aggregateCollection(t.ctx, { collectionId: raters.id }))).toMatchObject({ i18nKey: 'huvela.questionnaire.errors.results_after_close' });
    await closeCollection(t.ctx, { collectionId: raters.id });
    expect(await aggregateCollection(t.ctx, { collectionId: raters.id })).toMatchObject({ minGroupSize: 3, total: { suppressed: false, responses: 3 } });
  });

  it('keeps an answer final: a rater who answered cannot be removed, and the answer cannot be discarded', async () => {
    const { t, raters, admitted } = await arrangeRaters();
    expect(await rejection(withdrawAdmission(t.ctx, { admissionId: admitted[0]!.admissionId, reason: 'Wrong rater' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.admission_answered' });
    expect(await rejection(discardResponse(t.ctx, { collectionId: raters.id, personId: admitted[0]!.personId, reason: 'Wrong rater' })))
      .toMatchObject({ i18nKey: 'huvela.questionnaire.errors.anonymous_not_per_person' });
    expect(await withdrawAdmission(t.ctx, { admissionId: admitted[3]!.admissionId, reason: 'Not a peer' })).toMatchObject({ state: 'withdrawn' });
  });

  it('shows the promise of its protocol before the questions', async () => {
    const { t, admitted } = await arrangeRaters();
    const quiet = await t.asUser({ id: 'user-quiet', name: 'Quiet' }, { permissions: ['huvela.self.use'] });
    expect(await admissionToAnswer(quiet.ctx, { admissionId: admitted[3]!.admissionId })).toMatchObject({ identityMode: 'anonymous', protocol: 'rater_group', minGroupSize: 3 });
  });
});
