/**
 * The questionnaire engine (ADR 0009) through its entry point and routes: publish, open, admit,
 * submit and aggregate in each identity mode; typed errors; audit events; and attempts to tie an
 * anonymous answer to the person who gave it, through the interface and through the stored rows.
 */
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import admissionRoute from '../../../server/api/huvela/ui/questionnaire/admissions/[admissionId].get';
import submitRoute from '../../../server/api/huvela/ui/questionnaire/admissions/[admissionId]/answers.post';
import admissionsRoute from '../../../server/api/huvela/ui/questionnaire/admissions.get';
import { loadDemo } from '../../../server/demo/runner';
import { auditEvent } from '../../../server/kernel/audit/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import {
  type AnswerValue, type CollectionView, type IdentityMode, admissionStatus, admissionToAnswer, admitRespondent, aggregateCollection,
  changeIdentityMode, closeCollection, collectionResponses, myAdmissions, openCollection, publishQuestionnaire, readRelease, reviewableTexts, scoreResponse,
  submitAnswers,
} from '../../../server/kernel/questionnaire';
import { demo } from '../../../server/kernel/questionnaire/demo';
import {
  answer, collection, participation, questionnaireItem, questionnaireVersion, response,
} from '../../../server/kernel/questionnaire/schema';
import { type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor } from '../../support';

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

const person = (key: string) => deterministicId('questionnaire-test', key);

/** Another Host User of the same Organization, on the same database. */
function as(t: TestContext, userId: string): Promise<TestContext> {
  return createTestContext({ organization: t.organization, user: { id: userId, name: userId }, permissions: ['huvela.self.use'] });
}

const userOf = (t: TestContext) => (t.ctx.actor.kind === 'user' ? t.ctx.actor.userId : '');

/** Opens a collection of the pulse and returns it with its version. */
async function openPulse(t: TestContext, identityMode: IdentityMode, options: { dimensions?: string[]; minGroupSize?: number } = {}) {
  const { versionId } = await publishQuestionnaire(t.ctx, { definition: pulse });
  // Anonymous collections here are rater groups, which keep their responses and serve aggregates; the
  // tests below were written for a minimum of five (survey collections: protocols.test.ts).
  const protocol = identityMode === 'anonymous' ? { protocol: 'rater_group' as const, minGroupSize: 5 } : {};
  return openCollection(t.ctx, { versionId, identityMode, dataClass: 'performance', ...protocol, ...options });
}

/** Admits `count` Respondents, each with their own Host User, and has each answer. */
async function answeredBy(t: TestContext, target: CollectionView, people: readonly { key: string; group?: Record<string, string>; answers: Record<string, AnswerValue> }[]) {
  const admissions: { personId: Id; admissionId: Id; userId: string }[] = [];
  for (const entry of people) {
    const userId = `user-${entry.key}`;
    const personId = person(entry.key);
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId, userId }, group: entry.group });
    const respondent = await as(t, userId);
    await submitAnswers(respondent.ctx, { admissionId: admission.id, answers: entry.answers });
    admissions.push({ personId, admissionId: admission.id, userId });
  }
  return admissions;
}

const crowd = (count: number, group?: Record<string, string>, prefix = 'p') =>
  Array.from({ length: count }, (_, i) => ({ key: `${prefix}${i}`, group, answers: { workload: 1 + (i % 5), recommend: (i * 3) % 11 } }));

async function rejection(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  if (!HuvelaError.is(error)) throw new Error(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

describe('publishing', () => {
  it('publishes versions, keeps the same document as the same version, and records who published', async () => {
    const t = await createTestContext();
    const first = await expectAuditEvent(t, { action: 'questionnaire.version.published', subject: { kind: 'questionnaire_version' } },
      () => publishQuestionnaire(t.ctx, { definition: pulse }));
    expect(first).toMatchObject({ key: 'climate.pulse', number: 1 });

    const events = (await auditEventsOf(t)).length;
    expect(await publishQuestionnaire(t.ctx, { definition: structuredClone(pulse) })).toEqual(first);
    expect((await auditEventsOf(t)).length).toBe(events);

    const hidden = { ...pulse, items: pulse.items.map(item => (item.id === 'comment' ? { ...item, hidden: true } : item)) };
    expect(await publishQuestionnaire(t.ctx, { definition: hidden })).toMatchObject({ questionnaireId: first.questionnaireId, number: 2 });
  });

  it('refuses a version that removes or retypes an item, and an invalid document', async () => {
    const t = await createTestContext();
    await publishQuestionnaire(t.ctx, { definition: pulse });
    const removed = await rejection(publishQuestionnaire(t.ctx, { definition: { ...pulse, items: pulse.items.slice(0, 2) } }));
    expect(removed).toMatchObject({ code: 'domain_rule_violated', details: { problems: [{ rule: 'item_removed', item: 'comment' }] } });
    expect(await rejection(publishQuestionnaire(t.ctx, { definition: { ...pulse, formula: 'workload * 2' } }))).toMatchObject({ code: 'invalid_input' });
  });

  it('cannot change a published version, its items, a response or an answer in the database', async () => {
    const t = await createTestContext();
    const { versionId } = await publishQuestionnaire(t.ctx, { definition: pulse });
    await expect(t.db.update(questionnaireVersion).set({ number: 9 }).where(eq(questionnaireVersion.id, versionId))).rejects.toThrow();
    for (const table of [questionnaireVersion, questionnaireItem, response, answer]) await expectImmutable(t, table);
  });
});

describe('collections and admissions', () => {
  it('open with a minimum group size of five by default, never below three', async () => {
    const t = await createTestContext();
    const opened = await expectAuditEvent(t, { action: 'questionnaire.collection.opened' }, () => openPulse(t, 'anonymous'));
    expect(opened).toMatchObject({ identityMode: 'anonymous', minGroupSize: 5, state: 'open', dimensions: [] });
    expect(await rejection(openPulse(t, 'anonymous', { minGroupSize: 2 })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.min_group_size' });
    expect(await rejection(openPulse(t, 'anonymous', { dimensions: ['unit', 'unit'] }))).toMatchObject({ code: 'invalid_input' });
  });

  it('admit a Respondent once, with values of the collection\'s own dimensions only', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'anonymous', { dimensions: ['unit'] });
    const personId = person('ana');
    const admission = await expectAuditEvent(t, { action: 'questionnaire.admission.created', subject: { kind: 'questionnaire_admission', personId } },
      () => admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId, userId: 'user-ana' }, group: { unit: 'quality' } }));
    expect(admission).toMatchObject({ state: 'admitted', personId });
    expect(await rejection(admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId } })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_admitted' });
    expect(await rejection(admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('bia') }, group: { salary: 'high' } })))
      .toMatchObject({ code: 'invalid_input' });
  });

  it('let the identity mode change until the first response and never after, not even in the database', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'identified');
    const changed = await expectAuditEvent(t, {
      action: 'questionnaire.collection.identity_mode_changed',
      changed: [{ field: 'collection.identity_mode', from: 'identified', to: 'anonymous' }],
    }, () => changeIdentityMode(t.ctx, { collectionId: target.id, identityMode: 'anonymous', protocol: 'rater_group' }, { expectedVersion: 1 }));
    expect(changed).toMatchObject({ identityMode: 'anonymous', version: 2 });

    await answeredBy(t, changed, crowd(1));
    expect(await rejection(changeIdentityMode(t.ctx, { collectionId: target.id, identityMode: 'identified' })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.identity_mode_locked' });
    await expect(t.db.update(collection).set({ identityMode: 'identified' }).where(eq(collection.id, target.id))).rejects.toThrow();
  });

  it('refuse a close based on a stale version, and an admission or answer after closing', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'identified');
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('ana'), userId: 'user-ana' } });
    await changeIdentityMode(t.ctx, { collectionId: target.id, identityMode: 'confidential' });
    expect(await rejection(closeCollection(t.ctx, { collectionId: target.id }, { expectedVersion: 1 }))).toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(t, { action: 'questionnaire.collection.closed' }, () => closeCollection(t.ctx, { collectionId: target.id }, { expectedVersion: 2 }));
    expect(await rejection(admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('bia') } })))
      .toMatchObject({ i18nKey: 'huvela.questionnaire.errors.collection_closed' });
    const ana = await as(t, 'user-ana');
    expect(await rejection(submitAnswers(ana.ctx, { admissionId: admission.id, answers: { workload: 3, recommend: 9 } })))
      .toMatchObject({ i18nKey: 'huvela.questionnaire.errors.collection_closed' });
  });
});

describe('answering', () => {
  it('lists the viewer\'s open admissions and shows the questions without hidden items', async () => {
    const t = await createTestContext();
    const { versionId } = await publishQuestionnaire(t.ctx, {
      definition: { ...pulse, items: pulse.items.map(item => (item.id === 'comment' ? { ...item, hidden: true } : item)) },
    });
    const target = await openCollection(t.ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'employment' });
    const mine = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('ana'), userId: 'user-ana' } });
    await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('bia'), userId: 'user-bia' } });
    const ana = await as(t, 'user-ana');
    expect(await myAdmissions(ana.ctx, {})).toEqual([{ id: mine.id, title: pulse.title, description: null, identityMode: 'anonymous', about: null, questions: 2 }]);
    const shown = await admissionToAnswer(ana.ctx, { admissionId: mine.id });
    expect(shown).toMatchObject({ id: mine.id, state: 'admitted', open: true, identityMode: 'anonymous' });
    expect(shown.definition.items.map(item => item.id)).toEqual(['workload', 'recommend']);
  });

  it('serves nobody else\'s admission: another user, an unlinked admission and another Organization get not_found', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'identified');
    const ana = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('ana'), userId: 'user-ana' } });
    const unlinked = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('bia') } });
    const carla = await as(t, 'user-carla');
    for (const admissionId of [ana.id, unlinked.id]) {
      expect(await rejection(admissionToAnswer(carla.ctx, { admissionId }))).toMatchObject({ code: 'not_found' });
      expect(await rejection(submitAnswers(carla.ctx, { admissionId, answers: { workload: 1, recommend: 0 } }))).toMatchObject({ code: 'not_found' });
    }
    const other = await t.otherOrganization({ user: { id: 'user-ana' } });
    expect(await rejection(admissionToAnswer(other.ctx, { admissionId: ana.id }))).toMatchObject({ code: 'not_found' });
  });

  it('stores an identified response once, with its Respondent, and refuses a second submission', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'identified');
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('ana'), userId: 'user-ana' } });
    const ana = await as(t, 'user-ana');
    await expectAuditEvent(t, { action: 'questionnaire.response.submitted', subject: { kind: 'questionnaire_response', personId: person('ana') } },
      () => submitAnswers(ana.ctx, { admissionId: admission.id, answers: { workload: 4, recommend: 10, comment: 'Fine' } }));
    expect(await rejection(submitAnswers(ana.ctx, { admissionId: admission.id, answers: { workload: 1, recommend: 0 } })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_answered' });
    expect(await myAdmissions(ana.ctx, {})).toEqual([]);
    expect(await admissionStatus(t.ctx, { admissionId: admission.id })).toMatchObject({ state: 'answered', collectionState: 'open' });

    const reviewer = await t.asUser({ id: 'user-reviewer', name: 'Reviewer' }, { permissions: ['huvela.people.view'] });
    await grantFor(t, reviewer, { capabilities: ['huvela.people.view'], dataClasses: ['performance', 'employment'] });
    const reader = { capability: 'huvela.people.view' as const, subject: { personId: person('ana') } };
    const [stored] = await collectionResponses(reviewer.ctx, { collectionId: target.id, reader });
    expect(stored).toMatchObject({ respondentPersonId: person('ana'), about: null, answers: { workload: 4, recommend: 10, comment: 'Fine' } });
    expect(await scoreResponse(reviewer.ctx, { responseId: stored!.id, scoring: { kind: 'enps', item: 'recommend' }, reader })).toEqual({ value: 100, answered: 1, of: 1 });
  });

  it('names every missing or unfitting answer and stores nothing', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'anonymous');
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('ana'), userId: 'user-ana' } });
    const ana = await as(t, 'user-ana');
    const refused = await rejection(submitAnswers(ana.ctx, { admissionId: admission.id, answers: { workload: 9, salary: 'high' } }));
    expect(refused).toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['answers', 'salary'] }, { path: ['answers', 'workload'] }, { path: ['answers', 'recommend'] }] } });
    expect(await admissionStatus(t.ctx, { admissionId: admission.id })).toMatchObject({ state: 'admitted' });
  });
});

describe('results', () => {
  it('aggregate an identified collection while it is open, with nothing suppressed', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'identified', { dimensions: ['unit'] });
    await answeredBy(t, target, crowd(2, { unit: 'quality' }));
    const results = await aggregateCollection(t.ctx, { collectionId: target.id, groupBy: ['unit'] });
    expect(results).toMatchObject({ minGroupSize: null, participation: { admitted: 2, answered: 2 }, total: { suppressed: false, responses: 2 } });
    expect(results.cells).toMatchObject([{ group: { unit: 'quality' }, suppressed: false, responses: 2 }]);
  });

  it('release anonymous and confidential results only after closing, and never their rows or scores', async () => {
    for (const mode of ['anonymous', 'confidential'] as const) {
      const t = await createTestContext();
      const target = await openPulse(t, mode);
      await answeredBy(t, target, crowd(5));
      expect(await rejection(aggregateCollection(t.ctx, { collectionId: target.id })))
        .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.results_after_close' });
      const reader = { capability: 'huvela.people.view' as const, subject: { personId: person('ana') } };
      expect(await rejection(collectionResponses(t.ctx, { collectionId: target.id, reader })))
        .toMatchObject({ code: 'no_access', i18nKey: 'huvela.questionnaire.errors.no_individual_results' });
      const [row] = await t.db.select({ id: response.id }).from(response).where(eq(response.collectionId, target.id)).limit(1);
      expect(await rejection(scoreResponse(t.ctx, { responseId: row!.id, scoring: { kind: 'enps', item: 'recommend' }, reader }))).toMatchObject({ code: 'no_access' });
      await closeCollection(t.ctx, { collectionId: target.id });
      expect(await aggregateCollection(t.ctx, { collectionId: target.id })).toMatchObject({ identityMode: mode, minGroupSize: 5, total: { responses: 5 } });
    }
  });
});

describe('anonymity, attacked', () => {
  it('hides a group too small to protect, and the comments of a small collection', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'anonymous');
    await answeredBy(t, target, [...crowd(3), { key: 'solo', answers: { workload: 1, recommend: 0, comment: 'My manager shouts at me' } }]);
    await closeCollection(t.ctx, { collectionId: target.id });
    const results = await aggregateCollection(t.ctx, { collectionId: target.id });
    expect(results.total).toEqual({ group: {}, suppressed: true });
    expect(results.texts).toEqual([{ item: 'comment', suppressed: true }]);
    expect(JSON.stringify(results)).not.toContain('shouts');
  });

  it('refuses a combination of filters that isolates one person, and the difference that would reveal them', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'anonymous', { dimensions: ['unit', 'shift'] });
    await answeredBy(t, target, [
      ...crowd(6, { unit: 'assembly', shift: 'day' }, 'a'),
      { key: 'night', group: { unit: 'assembly', shift: 'night' }, answers: { workload: 1, recommend: 0 } },
      ...crowd(6, { unit: 'logistics', shift: 'night' }, 'l'),
      ...crowd(6, { unit: 'logistics', shift: 'day' }, 'm'),
    ]);
    await closeCollection(t.ctx, { collectionId: target.id });
    const isolated = await aggregateCollection(t.ctx, { collectionId: target.id, filters: { unit: 'assembly', shift: 'night' } });
    expect(isolated.total).toEqual({ group: {}, suppressed: true });
    // Assembly as a whole (7) minus its day shift (6) would be the night worker: one of the two is hidden.
    const unit = await aggregateCollection(t.ctx, { collectionId: target.id, filters: { unit: 'assembly' } });
    const day = await aggregateCollection(t.ctx, { collectionId: target.id, filters: { unit: 'assembly', shift: 'day' } });
    expect([unit.total.suppressed, day.total.suppressed]).toContain(true);
    // Asked as a breakdown instead, the same cells get the same answer.
    const byShift = await aggregateCollection(t.ctx, { collectionId: target.id, filters: { unit: 'assembly' }, groupBy: ['shift'] });
    expect(byShift.cells.find(cell => cell.group.shift === 'day')?.suppressed).toBe(day.total.suppressed);
    expect(byShift.cells.find(cell => cell.group.shift === 'night')?.suppressed).toBe(true);
  });

  it('stores nothing that ties an anonymous response to its Respondent: no column, no id order, no instant', async () => {
    const t = await createTestContext();
    const target = await openPulse(t, 'anonymous', { dimensions: ['unit'] });
    const answered = await answeredBy(t, target, crowd(7, { unit: 'assembly' }).map((entry, i) => ({ ...entry, answers: { ...entry.answers, comment: `note ${i}` } })));
    const [opened] = await t.db.select({ createdAt: collection.createdAt }).from(collection).where(eq(collection.id, target.id));
    const openingDay = `${opened!.createdAt.slice(0, 10)}T00:00:00.000Z`;

    // The response table has no column for a person, an admission, a user, an address or an agent;
    // `revision` is always 1 in an anonymous collection, whose responses are never returned;
    // `about_kind` and `about_id` are always null there (checked by the database), and so are the
    // means, recorder and note of an answer recorded on behalf, only identified.
    const columns = await t.db.execute<{ column_name: string }>(sql`
      select column_name from information_schema.columns where table_schema = 'huvela' and table_name = 'response' order by ordinal_position`);
    const names = (Array.isArray(columns) ? columns : (columns as { rows: { column_name: string }[] }).rows).map(row => row.column_name);
    expect(names).toEqual([
      'id', 'organization_id', 'created_at', 'collection_id', 'identity_mode', 'version_id', 'respondent_person_id', 'group_values', 'revision',
      'about_kind', 'about_id', 'on_behalf_means', 'on_behalf_recorded_by', 'on_behalf_note',
    ]);

    const responses = await t.db.select().from(response).where(eq(response.collectionId, target.id));
    const answers = await t.db.select().from(answer).where(sql`${answer.responseId} in (select id from huvela.response where collection_id = ${target.id})`);
    expect(responses).toHaveLength(7);
    for (const row of responses) {
      expect(row.respondentPersonId).toBeNull();
      expect(row.revision).toBe(1);
      expect([row.aboutKind, row.aboutId]).toEqual([null, null]);
      // UUID v4: random, no time in it, so ordering by id says nothing about who answered first.
      expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      // The same instant for every response: the day the collection opened, not when anyone answered.
      expect(row.createdAt).toBe(openingDay);
    }
    for (const row of answers) {
      expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
      expect(row.createdAt).toBe(openingDay);
    }

    // Participation says who answered and nothing about what: no response key, no group values left.
    const admissions = await t.db.select().from(participation).where(eq(participation.collectionId, target.id));
    expect(admissions.every(row => row.state === 'answered' && row.groupValues === null)).toBe(true);
    const identifying = new Set<string>(answered.flatMap(item => [item.personId, item.admissionId, item.userId]));
    const responseIds = new Set<string>(responses.map(row => row.id));
    const stored = JSON.stringify([responses, answers]);
    for (const value of identifying) expect(stored).not.toContain(value);
    expect(JSON.stringify(admissions)).not.toMatch(new RegExp([...responseIds].join('|')));

    // The audit trail says who answered which collection, never which response is theirs.
    const events = await t.db.select().from(auditEvent).where(and(eq(auditEvent.organizationId, t.organization.id), eq(auditEvent.action, 'questionnaire.admission.answered')));
    expect(events).toHaveLength(7);
    expect(JSON.stringify(events)).not.toMatch(new RegExp([...responseIds].join('|')));
    expect(events.map(event => event.subjectId).sort()).toEqual(answered.map(item => item.admissionId).sort());

    // And the command told the Respondent nothing that names their response.
    const late = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('late'), userId: 'user-late' } });
    const result = await submitAnswers((await as(t, 'user-late')).ctx, { admissionId: late.id, answers: { workload: 2, recommend: 5 } });
    expect(result).toEqual({ admissionId: late.id, identityMode: 'anonymous' });
  });

  it('gives the same results whatever order people answered in', async () => {
    const people = crowd(6, { unit: 'assembly' });
    const resultsFor = async (order: typeof people) => {
      const t = await createTestContext();
      const target = await openPulse(t, 'anonymous', { dimensions: ['unit'] });
      await answeredBy(t, target, order);
      await closeCollection(t.ctx, { collectionId: target.id });
      const { collectionId: _, ...results } = await aggregateCollection(t.ctx, { collectionId: target.id, groupBy: ['unit'] });
      return results;
    };
    expect(await resultsFor([...people].reverse())).toEqual(await resultsFor(people));
  });
});

describe('the routes', () => {
  it('list, show and answer the viewer\'s admission through the route wrapper', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    const target = await openPulse(t, 'anonymous');
    const admission = await admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('me'), userId: userOf(t) } });

    const list = await t.request<{ id: string }[]>(admissionsRoute);
    expect(list).toMatchObject({ status: 200, body: [{ id: admission.id, identityMode: 'anonymous', questions: 3 }] });
    const shown = await t.request(admissionRoute, { params: { admissionId: admission.id } });
    expect(shown).toMatchObject({ status: 200, body: { id: admission.id, open: true, definition: { key: 'climate.pulse' } } });

    const invalid = await t.request(submitRoute, { method: 'POST', params: { admissionId: admission.id }, body: { answers: { workload: 7 } } });
    expect(invalid).toMatchObject({ status: 400, body: { code: 'invalid_input', i18nKey: 'huvela.questionnaire.errors.answers_invalid' } });
    const sent = await t.request(submitRoute, { method: 'POST', params: { admissionId: admission.id }, body: { answers: { workload: 4, recommend: 8, comment: null } } });
    expect(sent).toMatchObject({ status: 201, body: { admissionId: admission.id, identityMode: 'anonymous' } });
    const again = await t.request(submitRoute, { method: 'POST', params: { admissionId: admission.id }, body: { answers: { workload: 4, recommend: 8 } } });
    expect(again).toMatchObject({ status: 422, body: { code: 'domain_rule_violated', i18nKey: 'huvela.questionnaire.errors.already_answered' } });
  });
});

async function arrangeAdmission(t: TestContext) {
  const target = await openPulse(t, 'identified');
  return admitRespondent(t.ctx, { collectionId: target.id, respondent: { personId: person('me'), userId: userOf(t) } });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/questionnaire/admissions',
  route: admissionsRoute,
  arrange: async (t) => {
    await arrangeAdmission(t);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/questionnaire/admissions/[admissionId]',
  route: admissionRoute,
  arrange: async t => ({ params: { admissionId: (await arrangeAdmission(t)).id } }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/questionnaire/admissions/[admissionId]/answers',
  route: submitRoute,
  arrange: async t => ({ method: 'POST', params: { admissionId: (await arrangeAdmission(t)).id }, body: { answers: { workload: 3, recommend: 7 } } }),
});

describe('the demo', () => {
  it('seeds an identified check-in, an open survey for the employee persona, and a closed survey released with a hidden cell', async () => {
    const t = await createTestContext();
    await loadDemo(t.ctx, { seeds: [{ module: 'questionnaire', demo }] });
    const mine = await myAdmissions(t.ctx, {});
    expect(mine.map(item => [item.title.en, item.identityMode])).toEqual([['Onboarding check-in', 'identified'], ['Climate pulse', 'anonymous']]);

    const [closed] = await t.db.select({ id: collection.id, protocol: collection.protocol }).from(collection)
      .where(and(eq(collection.organizationId, t.organization.id), eq(collection.state, 'closed')));
    expect(closed!.protocol).toBe('survey');
    expect(await t.db.select().from(response).where(eq(response.collectionId, closed!.id))).toEqual([]);
    const total = await readRelease(t.ctx, { collectionId: closed!.id, view: 'total' });
    expect(total).toMatchObject({ outcome: 'released', cells: [{ decision: 'shown' }] });
    expect(total.cells[0]!.composites.wellbeing).toEqual(expect.any(Number));
    const byEstablishment = await readRelease(t.ctx, { collectionId: closed!.id, view: 'by_establishment' });
    expect(byEstablishment.viewOutcome).toBe('released');
    expect(byEstablishment.cells.some(cell => cell.decision === 'hidden')).toBe(true);
    expect(byEstablishment.cells.some(cell => cell.decision === 'shown')).toBe(true);
    expect((await reviewableTexts(t.ctx, { collectionId: closed!.id, item: 'comment' })).length).toBeGreaterThanOrEqual(10);
  });
});
