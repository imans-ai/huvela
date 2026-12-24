/**
 * The tasks module through its entry point (ADR 0007): starting a Checklist from a template version
 * with owners and due days from the anchor; completing it in dependency order with the evidence
 * each Task requires, checked by the module that owns it; completion without evidence refused;
 * typed errors, audit events and a version conflict; a later template version leaving a started
 * Checklist alone; reassignment; the overdue notice through the scheduler; the review Task of a
 * break-glass; the access cases of the Checklist route; the demo seed.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { grantAccess, listProfiles, openBreakGlass } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { createContext } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { drainOutbox, subscribe } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { admitRespondent, openCollection, publishQuestionnaire, submitAnswers } from '../../../server/kernel/questionnaire';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import {
  BREAK_GLASS_TEMPLATE, type TaskTemplateDefinition, checklist, checklistsOf, completeTask, instantiateChecklist, linkEvidence, listTemplates, pendingTaskCount,
  pendingTasks, publishTemplateVersion, reassignTask, taskCompleted, taskDetail,
} from '../../../server/kernel/tasks';
import { demo } from '../../../server/kernel/tasks/demo';
import { taskList, taskTemplateVersion } from '../../../server/kernel/tasks/schema';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import checklistRoute from '../../../server/api/huvela/ui/tasks/lists/[listId].get';
import completeRoute from '../../../server/api/huvela/ui/tasks/[taskId]/complete.post';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor, seen,
  testLegalEntities, testSubjectKind,
} from '../../support';

const START = LocalDate.parse('2020-01-02');
const ANCHOR = LocalDate.parse('2026-11-16');
const after = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'after' }) as const;
const before = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'before' }) as const;

const unregister: (() => void)[] = [];
afterAll(() => unregister.forEach(cleanup => cleanup()));

beforeAll(() => {
  unregister.push(
    registerDefaults('access', accessDefaults),
    registerDefaults('documents', documentsDefaults),
    registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration }))),
  );
});

const perTest: (() => void)[] = [];

afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
});

/** Equipment by the manager before the start; a questionnaire by the newcomer; a welcome by HR after the equipment; a review by the Unit Head (nobody: the administrator) last. */
const ONBOARDING: TaskTemplateDefinition = {
  items: [
    { key: 'equipment', title: 'Prepare the equipment', owner: { kind: 'line_manager', level: 1 }, due: before(2), evidence: { kind: 'confirmation' } },
    { key: 'survey', title: 'Answer the first-week questionnaire', owner: { kind: 'participant', role: 'newcomer' }, due: after(5), evidence: { kind: 'questionnaire' } },
    { key: 'welcome', title: 'Welcome meeting', owner: { kind: 'profile_holders', profile: 'hr_generalist' }, due: after(1), evidence: { kind: 'none' }, dependsOn: ['equipment'] },
    { key: 'review', title: 'Review the onboarding', owner: { kind: 'unit_head' }, evidence: { kind: 'confirmation' }, dependsOn: ['survey', 'welcome'] },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

interface World {
  readonly t: TestContext;
  readonly le: Id;
  readonly manager: { relationshipId: Id; personId: Id };
  readonly newcomer: { relationshipId: Id; personId: Id };
  readonly hrPerson: { relationshipId: Id; personId: Id };
  readonly managerUser: TestContext;
  readonly newcomerUser: TestContext;
  readonly hrUser: TestContext;
  readonly adminUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id | null, permissions: readonly `${string}.${string}.${string}`[] = ['huvela.tasks.use']): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  if (personId) await linkFor(t, user, personId);
  else await seen(user);
  return user;
}

async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: readonly Id[] | null): Promise<void> {
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant across Legal Entities', reason: 'Test' });
}

async function world(options: { clock?: ReturnType<typeof manualClock> } = {}): Promise<World> {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  const [le] = await testLegalEntities(t, 1);
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le!, start: START });
  const newcomer = t.people.addRelationship({ name: 'Nina Newcomer', legalEntityId: le!, start: LocalDate.parse('2026-11-02'), managerId: manager.relationshipId });
  const hrPerson = t.people.addRelationship({ name: 'Helena HR', legalEntityId: le!, start: START });
  const managerUser = await userFor(t, 'manager', manager.personId);
  const newcomerUser = await userFor(t, 'newcomer', newcomer.personId);
  const hrUser = await userFor(t, 'hr', hrPerson.personId);
  await grantProfile(t, hrUser, 'hr_generalist', [le!]);
  const adminPerson = t.people.addRelationship({ name: 'Ana Admin', legalEntityId: le!, start: START });
  const adminUser = await userFor(t, 'admin', adminPerson.personId, ['huvela.tasks.use', 'huvela.tasks.manage']);
  await grantProfile(t, adminUser, 'administrator', null);
  return { t, le: le!, manager, newcomer, hrPerson, managerUser, newcomerUser, hrUser, adminUser };
}

async function start(w: World, definition: TaskTemplateDefinition = ONBOARDING, anchor: LocalDate = ANCHOR) {
  const version = await publishTemplateVersion(w.t.ctx, { key: 'tasks-test.onboarding', name: 'Onboarding', definition });
  const started = await instantiateChecklist(w.t.ctx, {
    templateVersionId: version.id,
    anchor,
    subject: { kind: testSubjectKind, id: newId(), relationshipId: w.newcomer.relationshipId },
    participants: { newcomer: [{ personId: w.newcomer.personId, userId: null }] },
  });
  const byKey = (key: string) => started.tasks.find(item => item.key === key)!;
  return { version, started, byKey };
}

/** A questionnaire admission for a Person, answered by their user when `answer` is set. */
async function admission(w: World, personId: Id, user: TestContext, answer: boolean): Promise<Id> {
  const { versionId } = await publishQuestionnaire(w.t.ctx, {
    definition: { key: 'tasks-test.first_week', title: { 'pt-br': 'Primeira semana', 'en': 'First week', 'es': 'Primera semana' }, items: [{ id: 'fine', type: 'scale', text: { 'pt-br': 'Tudo bem?', 'en': 'All good?', 'es': '¿Todo bien?' }, scale: { min: 1, max: 5 } }] },
  });
  const collection = await openCollection(w.t.ctx, { versionId, identityMode: 'identified', dataClass: 'employment' });
  const admitted = await admitRespondent(w.t.ctx, { collectionId: collection.id, respondent: { personId, userId: user.session.user.id } });
  if (answer) await submitAnswers(user.ctx, { admissionId: admitted.id, answers: { fine: 4 } });
  return admitted.id;
}

const versionOf = async (user: TestContext, taskId: Id) => (await taskDetail(user.ctx, { taskId })).version;

describe('starting a Checklist', () => {
  it('fixes owners and due days from the anchor, and tells the owners of the Tasks that wait for nothing', async () => {
    const w = await world();
    const published = await expectAuditEvent(w.t, { action: 'tasks.task_template_version.published', subject: { kind: 'task_template_version' } }, () =>
      publishTemplateVersion(w.t.ctx, { key: 'tasks-test.onboarding', name: 'Onboarding', definition: ONBOARDING }));
    expect(published).toMatchObject({ number: 1, status: 'published' });
    const started = await expectAuditEvent(w.t, { action: 'tasks.task_list.started', subject: { kind: 'task_list' } }, () =>
      instantiateChecklist(w.t.ctx, {
        templateVersionId: published.id,
        anchor: ANCHOR,
        subject: { kind: testSubjectKind, id: newId(), relationshipId: w.newcomer.relationshipId },
        participants: { newcomer: [{ personId: w.newcomer.personId, userId: null }] },
      }));
    expect(started.tasks.map(item => [item.key, item.dueOn])).toEqual([
      ['equipment', '2026-11-14'],
      ['survey', '2026-11-21'],
      ['welcome', '2026-11-17'],
      ['review', null],
    ]);
    const owners = Object.fromEntries(started.tasks.map(item => [item.key, item.owners]));
    expect(owners.equipment).toEqual([{ personId: w.manager.personId, userId: null }]);
    expect(owners.survey).toEqual([{ personId: w.newcomer.personId, userId: null }]);
    expect(owners.welcome).toEqual([{ personId: w.hrPerson.personId, userId: 'hr' }]);
    expect(owners.review).toEqual([expect.objectContaining({ userId: 'admin' })]);

    expect((await pendingTasks(w.managerUser.ctx, {})).map(item => item.title)).toEqual(['Prepare the equipment']);
    expect((await pendingTasks(w.newcomerUser.ctx, {})).map(item => item.title)).toEqual(['Answer the first-week questionnaire']);
    expect(await pendingTaskCount(w.hrUser.ctx, {})).toBe(0);
    expect((await myNotifications(w.managerUser.ctx, {})).items.map(item => item.type)).toContain('tasks.task_assigned');
    expect((await myNotifications(w.hrUser.ctx, {})).items.map(item => item.type)).not.toContain('tasks.task_assigned');

    const view = await checklist(w.managerUser.ctx, { listId: started.listId });
    expect(view).toMatchObject({ personId: w.newcomer.personId, personName: 'Nina Newcomer', templateVersion: 1, state: 'open', progress: { done: 0, total: 4 } });
    expect(view.tasks.find(item => item.key === 'welcome')!.waitingOn).toEqual(['equipment']);
  });
});

describe('completing a Checklist', () => {
  it('completes Tasks in dependency order with their evidence, then closes the Checklist and tells the area', async () => {
    const w = await world();
    const { started, byKey } = await start(w);
    const welcome = byKey('welcome').taskId;
    await expect(completeTask(w.hrUser.ctx, { taskId: welcome })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tasks.waiting_on' } });

    const equipment = byKey('equipment').taskId;
    const done = await expectAuditEvent(w.t, { action: 'tasks.task.completed', subject: { kind: 'task', id: equipment } }, () =>
      completeTask(w.managerUser.ctx, { taskId: equipment, evidence: { kind: 'confirmation', confirmed: true, note: ' Notebook entregue ' } }, { expectedVersion: 1 }));
    expect(done).toMatchObject({ state: 'done', version: 2, listState: 'open' });
    expect((await taskDetail(w.managerUser.ctx, { taskId: equipment })).evidence).toEqual({ kind: 'confirmation', confirmed: true, note: 'Notebook entregue' });
    expect((await pendingTasks(w.hrUser.ctx, {})).map(item => item.taskId)).toEqual([welcome]);
    expect((await myNotifications(w.hrUser.ctx, {})).items.map(item => item.type)).toContain('tasks.task_assigned');
    await completeTask(w.hrUser.ctx, { taskId: welcome });

    const survey = byKey('survey').taskId;
    const admissionId = await admission(w, w.newcomer.personId, w.newcomerUser, false);
    await expect(completeTask(w.newcomerUser.ctx, { taskId: survey, evidence: { kind: 'questionnaire', admissionId } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tasks.evidence_not_ready' } });
    await submitAnswers(w.newcomerUser.ctx, { admissionId, answers: { fine: 5 } });
    await completeTask(w.newcomerUser.ctx, { taskId: survey, evidence: { kind: 'questionnaire', admissionId } });

    const finished = await completeTask(w.adminUser.ctx, { taskId: byKey('review').taskId, evidence: { kind: 'confirmation', confirmed: true } });
    expect(finished.listState).toBe('done');
    expect(await checklist(w.adminUser.ctx, { listId: started.listId })).toMatchObject({ state: 'done', progress: { done: 4, total: 4, overdue: 0 } });
    const events = await w.t.db.select({ type: outboxEvent.type }).from(outboxEvent).where(eq(outboxEvent.organizationId, w.t.organization.id));
    expect(events.filter(item => item.type === 'tasks.task.completed.v1')).toHaveLength(4);
    expect(events.filter(item => item.type === 'tasks.taskList.completed.v1')).toHaveLength(1);
  });

  it('delivers the completion events to an area that subscribes', async () => {
    const w = await world();
    const heard: string[] = [];
    perTest.push(subscribe(taskCompleted, {
      name: 'tasks-test.heard',
      async handle(_ctx, event) {
        heard.push(event.data.itemKey);
      },
    }));
    const { byKey } = await start(w);
    await completeTask(w.managerUser.ctx, { taskId: byKey('equipment').taskId, evidence: { kind: 'confirmation', confirmed: true } });
    await drainOutbox(w.t.ctx);
    expect(heard).toEqual(['equipment']);
  });

  it('refuses completion without the evidence the Task requires', async () => {
    const w = await world();
    const { byKey } = await start(w, {
      ...ONBOARDING,
      items: [...ONBOARDING.items, { key: 'policy', title: 'Accept the code of conduct', owner: { kind: 'participant', role: 'newcomer' }, evidence: { kind: 'acceptance' } }],
    });
    const equipment = byKey('equipment').taskId;
    await expect(completeTask(w.managerUser.ctx, { taskId: equipment })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.evidence_required' } });
    await expect(completeTask(w.managerUser.ctx, { taskId: equipment, evidence: { kind: 'confirmation', confirmed: false } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.confirmation_required' } });
    await expect(completeTask(w.managerUser.ctx, { taskId: equipment, evidence: { kind: 'none' } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.evidence_required' } });

    const survey = byKey('survey').taskId;
    const someoneElses = await admission(w, w.hrPerson.personId, w.hrUser, true);
    await expect(completeTask(w.newcomerUser.ctx, { taskId: survey, evidence: { kind: 'questionnaire', admissionId: someoneElses } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tasks.evidence_other_person' } });
    await expect(completeTask(w.newcomerUser.ctx, { taskId: survey, evidence: { kind: 'acceptance', requestId: newId() } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.evidence_kind' } });

    const policy = byKey('policy').taskId;
    await expect(completeTask(w.newcomerUser.ctx, { taskId: policy, evidence: { kind: 'acceptance', requestId: newId() } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tasks.evidence_not_linked' } });
    const linked = newId();
    await expectAuditEvent(w.t, { action: 'tasks.task.evidence_linked' }, () => linkEvidence(w.t.ctx, { taskId: policy, evidence: { kind: 'acceptance', requestId: linked } }));
    await expect(completeTask(w.newcomerUser.ctx, { taskId: policy })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tasks.evidence_not_found' } });
    expect((await taskDetail(w.newcomerUser.ctx, { taskId: policy })).expected).toEqual({ evidence: { kind: 'acceptance', requestId: linked }, status: { ready: false, rule: 'evidence_not_found' } });
  });
  it('takes an issued Document of the required type about the Checklist\'s Person, chosen among those the owner may read', async () => {
    const w = await world();
    const hr = await w.t.asUser({ id: 'hr', name: 'hr' }, { permissions: ['huvela.tasks.use', 'huvela.documents.view', 'huvela.documents.manage'] });
    await grantFor(w.t, hr, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'] });
    const { byKey } = await start(w, {
      items: [{ key: 'address', title: 'Proof of address', owner: { kind: 'profile_holders', profile: 'hr_generalist' }, evidence: { kind: 'document', documentType: 'proof_of_address' } }],
      fallback: { kind: 'profile_holders', profile: 'administrator' },
    });
    const pdf = (text: string) => ({ name: `${text}.pdf`, content: Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`).toString('base64') });
    const contract = await storeDocument(hr.ctx, { type: 'employment_contract', relationshipId: w.newcomer.relationshipId, dataClass: 'employment', file: pdf('contract') });
    const address = await storeDocument(hr.ctx, { type: 'proof_of_address', relationshipId: w.newcomer.relationshipId, dataClass: 'personal_identity', file: pdf('address') });
    const taskId = byKey('address').taskId;
    expect((await taskDetail(hr.ctx, { taskId })).documentChoices.map(item => item.documentId)).toEqual([address.id]);
    await expect(completeTask(hr.ctx, { taskId, evidence: { kind: 'document', documentId: contract.id } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tasks.evidence_wrong_type' } });
    await completeTask(hr.ctx, { taskId, evidence: { kind: 'document', documentId: address.id } });
    expect((await taskDetail(hr.ctx, { taskId })).evidence).toEqual({ kind: 'document', documentId: address.id });
  });
});

describe('typed errors and versions', () => {
  it('refuses a non-owner, an unknown template version and a template that cannot be published', async () => {
    const w = await world();
    const { byKey } = await start(w);
    await expect(completeTask(w.hrUser.ctx, { taskId: byKey('equipment').taskId, evidence: { kind: 'confirmation', confirmed: true } }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'tasks.not_an_owner' } });
    await expect(instantiateChecklist(w.t.ctx, { templateVersionId: newId(), anchor: ANCHOR, subject: { kind: testSubjectKind, id: newId() } }))
      .rejects.toMatchObject({ code: 'not_found' });
    await expect(publishTemplateVersion(w.t.ctx, {
      key: 'tasks-test.circle',
      name: 'Circle',
      definition: {
        items: [
          { key: 'a', title: 'A', owner: { kind: 'unit_head' }, evidence: { kind: 'none' }, dependsOn: ['b'] },
          { key: 'b', title: 'B', owner: { kind: 'unit_head' }, evidence: { kind: 'none' }, dependsOn: ['a'] },
        ],
        fallback: { kind: 'unit_head' },
      },
    })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.template.circular_dependency' } });
    await expect(publishTemplateVersion(w.t.ctx, { key: 'Not a key', name: 'x', definition: ONBOARDING })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('answers a version conflict to a completion on a stale version, through the route as well', async () => {
    const w = await world();
    const { byKey } = await start(w);
    const equipment = byKey('equipment').taskId;
    await expect(completeTask(w.managerUser.ctx, { taskId: equipment, evidence: { kind: 'confirmation', confirmed: true } }, { expectedVersion: 7 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const response = await w.managerUser.request(completeRoute, {
      method: 'POST', params: { taskId: equipment }, body: { evidence: { kind: 'confirmation', confirmed: true } }, headers: { 'if-match': '"0"' },
    });
    expect(response).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    const ok = await w.managerUser.request(completeRoute, {
      method: 'POST', params: { taskId: equipment }, body: { evidence: { kind: 'confirmation', confirmed: true } }, headers: { 'if-match': `"${await versionOf(w.managerUser, equipment)}"` },
    });
    expect(ok).toMatchObject({ status: 200, body: { state: 'done' } });
  });
});

describe('template versions', () => {
  it('keeps a started Checklist on its version, publishes a change as a new immutable version, and changes nothing for the same definition', async () => {
    const w = await world();
    const { started } = await start(w);
    const changed: TaskTemplateDefinition = {
      ...ONBOARDING,
      items: [{ ...ONBOARDING.items[0]!, title: 'Prepare the notebook and the badge' }, ...ONBOARDING.items.slice(1), { key: 'lunch', title: 'Lunch with the team', owner: { kind: 'line_manager', level: 1 }, evidence: { kind: 'none' } }],
    };
    const second = await publishTemplateVersion(w.t.ctx, { key: 'tasks-test.onboarding', name: 'Onboarding', definition: changed }, { expectedVersion: 1 });
    expect(second).toMatchObject({ number: 2, status: 'published' });
    await expect(publishTemplateVersion(w.t.ctx, { key: 'tasks-test.onboarding', name: 'Onboarding', definition: ONBOARDING }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const before = (await auditEventsOf(w.t)).length;
    expect(await publishTemplateVersion(w.t.ctx, { key: 'tasks-test.onboarding', name: 'Onboarding', definition: structuredClone(changed) })).toMatchObject({ id: second.id, status: 'unchanged' });
    expect((await auditEventsOf(w.t)).length).toBe(before);

    const old = await checklist(w.managerUser.ctx, { listId: started.listId });
    expect(old.templateVersion).toBe(1);
    expect(old.tasks.map(item => item.title)).toEqual(['Prepare the equipment', 'Answer the first-week questionnaire', 'Welcome meeting', 'Review the onboarding']);
    const fresh = await instantiateChecklist(w.t.ctx, { templateVersionId: second.id, anchor: ANCHOR, subject: { kind: testSubjectKind, id: newId(), relationshipId: w.newcomer.relationshipId } });
    expect(fresh.tasks.map(item => item.key)).toContain('lunch');

    const templates = await listTemplates(w.adminUser.ctx, {});
    expect(templates.find(item => item.key === 'tasks-test.onboarding')).toMatchObject({ latest: { number: 2 }, versions: [{ number: 2 }, { number: 1 }] });
    await expectImmutable(w.t, taskTemplateVersion);
  });
});

describe('reassignment', () => {
  it('lets a manager of tasks hand a Task to someone, who is told, and refuses anyone else', async () => {
    const w = await world();
    const { byKey } = await start(w);
    const equipment = byKey('equipment').taskId;
    await expect(reassignTask(w.managerUser.ctx, { taskId: equipment, personId: w.hrPerson.personId, reason: 'Férias' })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(reassignTask(w.adminUser.ctx, { taskId: equipment, personId: w.hrPerson.personId, reason: ' ' })).rejects.toMatchObject({ code: 'invalid_input' });
    const moved = await expectAuditEvent(w.t, { action: 'tasks.task.reassigned', subject: { kind: 'task', id: equipment } }, () =>
      reassignTask(w.adminUser.ctx, { taskId: equipment, personId: w.hrPerson.personId, reason: 'O gestor está de férias' }, { expectedVersion: 1 }));
    expect(moved.version).toBe(2);
    expect((await pendingTasks(w.hrUser.ctx, {})).map(item => item.taskId)).toEqual([equipment]);
    expect(await pendingTaskCount(w.managerUser.ctx, {})).toBe(0);
    await completeTask(w.hrUser.ctx, { taskId: equipment, evidence: { kind: 'confirmation', confirmed: true } });
  });
});

describe('overdue', () => {
  it('is computed when read, and the owners are told once through due work', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const { started, byKey } = await start(w, ONBOARDING, LocalDate.parse('2026-11-10'));
    const equipment = byKey('equipment').taskId;
    expect(byKey('equipment').dueOn).toBe('2026-11-08');
    expect((await pendingTasks(w.managerUser.ctx, {}))[0]).toMatchObject({ taskId: equipment, overdue: true });
    expect(await runDue(w.t.ctx, {})).toMatchObject({ ran: expect.any(Number) });
    const notices = (await myNotifications(w.managerUser.ctx, {})).items.filter(item => item.type === 'tasks.task_overdue');
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ link: `/huvela/tasks/${equipment}` });
    clock.advance(Duration.hours(30));
    await runDue(w.t.ctx, {});
    expect((await myNotifications(w.managerUser.ctx, {})).items.filter(item => item.type === 'tasks.task_overdue')).toHaveLength(1);
    expect((await checklist(w.managerUser.ctx, { listId: started.listId })).progress.overdue).toBeGreaterThanOrEqual(1);
    await completeTask(w.managerUser.ctx, { taskId: equipment, evidence: { kind: 'confirmation', confirmed: true } });
    expect((await taskDetail(w.managerUser.ctx, { taskId: equipment })).overdue).toBe(false);
  });
});

describe('break-glass review', () => {
  it('opens a review Task for the reviewers, never for the user who opened the break-glass', async () => {
    const w = await world();
    const reviewer = await userFor(w.t, 'reviewer', null);
    await grantProfile(w.t, reviewer, 'administrator', null);
    const onCall = await userFor(w.t, 'on-call', null, ['huvela.tasks.use', 'huvela.access.break_glass']);
    const glass = await openBreakGlass(onCall.ctx, { reason: 'Payroll incident INC-2231 at night' });
    await drainOutbox(w.t.ctx);
    await drainOutbox(w.t.ctx);
    await drainOutbox(w.t.ctx);
    const pending = await pendingTasks(reviewer.ctx, {});
    expect(pending).toEqual([expect.objectContaining({ templateKey: BREAK_GLASS_TEMPLATE, titleKey: 'huvela.tasks.builtin.break_glass_review.review', requirement: 'confirmation' })]);
    expect(await pendingTaskCount(onCall.ctx, {})).toBe(0);
    await expect(checklist(onCall.ctx, { listId: pending[0]!.listId })).rejects.toMatchObject({ code: 'not_found' });
    expect(await checklistsOf(reviewer.ctx, { subject: { kind: 'access_grant', id: glass.id } })).toHaveLength(1);
    await completeTask(reviewer.ctx, { taskId: pending[0]!.taskId, evidence: { kind: 'confirmation', confirmed: true, note: 'Incidente confirmado com a folha.' } });
    expect(await pendingTaskCount(w.adminUser.ctx, {})).toBe(0);
  });
});

describe('access cases', () => {
  const definition: TaskTemplateDefinition = {
    items: [{ key: 'check', title: 'Check', owner: { kind: 'profile_holders', profile: 'nobody_holds_this' }, evidence: { kind: 'none' } }],
    fallback: { kind: 'profile_holders', profile: 'nobody_holds_this' },
  };
  const startFor = async (t: TestContext, subject: { personId: Id; relationshipId: Id; legalEntityId: Id }) => {
    const version = await publishTemplateVersion(t.ctx, { key: 'tasks-test.access', name: 'Access', definition });
    return instantiateChecklist(t.ctx, { templateVersionId: version.id, anchor: ANCHOR, subject: { kind: testSubjectKind, id: newId(), relationshipId: subject.relationshipId } });
  };
  describeAccessCases({
    name: 'GET /api/huvela/ui/tasks/lists/[listId]',
    route: checklistRoute,
    arrange: async (t) => {
      const [legalEntityId] = await testLegalEntities(t, 1);
      const relationship = t.people.addRelationship({ name: 'Arranged Subject', legalEntityId: legalEntityId!, start: START });
      const started = await startFor(t, { ...relationship, legalEntityId: legalEntityId! });
      return { params: { listId: started.listId } };
    },
    population: {
      capability: 'huvela.tasks.use',
      arrange: async (t, subject) => ({ request: { params: { listId: (await startFor(t, subject)).listId } } }),
    },
  });
});

describe('the demo', () => {
  it('seeds an onboarding template and a Checklist half done for the developer about to start, with the HR persona\'s Task overdue', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    await loadDemo(ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'access', demo: accessDemo }, { module: 'tasks', demo }] });
    const admin = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const templates = await listTemplates(admin, {});
    expect(templates.map(item => item.key)).toContain('people.onboarding');
    const lists = await t.db.select().from(taskList)
      .where(and(eq(taskList.organizationId, t.organization.id), eq(taskList.templateKey, 'people.onboarding')));
    expect(lists).toHaveLength(1);
    const persona = await t.asUser({ id: 'demo-persona:hr_generalist', name: 'hr_generalist' }, { permissions: ['huvela.tasks.use'] });
    const hrCtx = createContext({ host: { ...host, session: persona.session }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const view = await checklist(hrCtx, { listId: lists[0]!.id });
    expect(view.progress.done).toBeGreaterThan(0);
    expect(view.progress.done).toBeLessThan(view.progress.total);
    expect(view.progress.overdue).toBe(1);
    expect((await pendingTasks(hrCtx, {})).find(item => item.listId === lists[0]!.id)).toMatchObject({ overdue: true });
  });
});
