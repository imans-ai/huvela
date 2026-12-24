/**
 * The life-cycle additions of the tasks module through its entry point (ADR 0080): a
 * Checklist opened from a resolved definition with named anchors and due rules that name an anchor
 * or another item; ad hoc Tasks; rescheduling with a dry run; a participant bound after opening;
 * waived and cancelled Tasks; `record` evidence checked by its owner; completion on behalf of an
 * owner without a Host User; a hidden Checklist that sends nothing until released.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { type Id, newId } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { drainOutbox, subscribe } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import {
  type ChecklistDefinition, addTasks, bindParticipant, cancelTask, checklist, completeOnBehalf, completeTask, openChecklist, pendingTaskCount, pendingTasks,
  previewReschedule, registerRecordEvidence, releaseChecklist, reschedule, taskDetail, taskWaived, waiveTask,
} from '../../../server/kernel/tasks';
import { task, taskList } from '../../../server/kernel/tasks/schema';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, expectAuditEvent, linkFor, seen, testLegalEntities, testSubjectKind,
} from '../../support';

const START = LocalDate.parse('2020-01-02');
const FIRST_DAY = LocalDate.parse('2026-11-16');
const LAST_DAY = LocalDate.parse('2026-12-18');
const after = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'after' }) as const;
const before = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'before' }) as const;

const perTest: (() => void)[] = [];
afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
});

/**
 * A run of a fictional journey: equipment before the first day (the manager), a buddy meeting after
 * the first day (the buddy, bound later), a plant-floor briefing by the newcomer (no Host User), a
 * check-in after the briefing, and an exit interview counted from the last day.
 */
const DEFINITION: ChecklistDefinition = {
  key: 'lifecycle-test.onboarding',
  name: 'Onboarding',
  items: [
    { key: 'equipment', title: 'Prepare the equipment', owner: { kind: 'line_manager', level: 1 }, due: { anchor: 'first_day', rule: before(2) }, evidence: { kind: 'confirmation' } },
    { key: 'buddy_meeting', title: 'Meet the buddy', owner: { kind: 'participant', role: 'buddy' }, due: { anchor: 'first_day', rule: after(3) }, evidence: { kind: 'none' } },
    { key: 'briefing', title: 'Safety briefing', owner: { kind: 'participant', role: 'newcomer' }, due: { anchor: 'first_day', rule: after(1) }, evidence: { kind: 'confirmation' } },
    { key: 'check_in', title: 'Check in after the briefing', owner: { kind: 'line_manager', level: 1 }, due: { afterItem: 'briefing', rule: after(2) }, evidence: { kind: 'none' }, dependsOn: ['briefing'] },
    { key: 'exit_interview', title: 'Exit interview', owner: { kind: 'line_manager', level: 1 }, due: { anchor: 'last_day', rule: before(1) }, evidence: { kind: 'none' } },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

interface World {
  readonly t: TestContext;
  readonly newcomer: { relationshipId: Id; personId: Id };
  readonly manager: { relationshipId: Id; personId: Id };
  readonly buddy: { relationshipId: Id; personId: Id };
  readonly managerUser: TestContext;
  readonly newcomerUser: TestContext;
  readonly buddyUser: TestContext;
  readonly adminUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id | null, permissions: readonly `${string}.${string}.${string}`[] = ['huvela.tasks.use']): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  if (personId) await linkFor(t, user, personId);
  else await seen(user);
  return user;
}

async function world(options: { clock?: ReturnType<typeof manualClock> } = {}): Promise<World> {
  perTest.push(registerDefaults('access', accessDefaults));
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  const [le] = await testLegalEntities(t, 1);
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le!, start: START });
  const newcomer = t.people.addRelationship({ name: 'Nina Newcomer', legalEntityId: le!, start: LocalDate.parse('2026-11-02'), managerId: manager.relationshipId });
  const buddy = t.people.addRelationship({ name: 'Beto Buddy', legalEntityId: le!, start: START });
  const managerUser = await userFor(t, 'manager', manager.personId);
  const newcomerUser = await userFor(t, 'newcomer', newcomer.personId);
  const buddyUser = await userFor(t, 'buddy', buddy.personId);
  const adminPerson = t.people.addRelationship({ name: 'Ana Admin', legalEntityId: le!, start: START });
  const adminUser = await userFor(t, 'admin', adminPerson.personId, ['huvela.tasks.use', 'huvela.tasks.manage']);
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'administrator')!;
  await grantAccess(admin.ctx, { userId: adminUser.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  return { t, newcomer, manager, buddy, managerUser, newcomerUser, buddyUser, adminUser };
}

/** The newcomer is the Person the run is about and has no Host User among its owners (userId null). */
async function open(w: World, options: { hidden?: boolean; definition?: ChecklistDefinition; participants?: Record<string, { personId: Id; userId: string | null }[]> } = {}) {
  const started = await openChecklist(w.t.ctx, {
    definition: options.definition ?? DEFINITION,
    origin: { area: 'journeys', ref: 'run-1' },
    anchors: { first_day: FIRST_DAY, last_day: LAST_DAY },
    subject: { kind: testSubjectKind, id: newId(), relationshipId: w.newcomer.relationshipId },
    participants: options.participants ?? { newcomer: [{ personId: w.newcomer.personId, userId: null }] },
    ...(options.hidden ? { hidden: true } : {}),
  });
  const byKey = (key: string) => started.tasks.find(item => item.key === key)!;
  return { started, byKey };
}

const confirm = { kind: 'confirmation', confirmed: true } as const;
const dueOf = async (w: World, listId: Id) => Object.fromEntries((await checklist(w.adminUser.ctx, { listId })).tasks.map(item => [item.key, item.dueOn]));

describe('openChecklist', () => {
  it('opens from a resolved definition stored on the Checklist, with due rules from named anchors', async () => {
    const w = await world();
    const { started, byKey } = await expectAuditEvent(w.t, { action: 'tasks.task_list.opened', subject: { kind: 'task_list' } }, () => open(w));
    expect(started.tasks.map(item => [item.key, item.dueOn])).toEqual([
      ['equipment', '2026-11-14'],
      ['buddy_meeting', '2026-11-19'],
      ['briefing', '2026-11-17'],
      ['check_in', null],
      ['exit_interview', '2026-12-17'],
    ]);
    expect(byKey('equipment').owners).toEqual([{ personId: w.manager.personId, userId: null }]);
    const view = await checklist(w.adminUser.ctx, { listId: started.listId });
    expect(view).toMatchObject({ templateKey: 'lifecycle-test.onboarding', origin: { area: 'journeys', ref: 'run-1' }, hidden: false, personId: w.newcomer.personId });
    const [row] = await w.t.db.select().from(taskList).where(eq(taskList.id, started.listId));
    expect(row).toMatchObject({ templateVersionId: null, originArea: 'journeys', originRef: 'run-1', definition: expect.objectContaining({ key: 'lifecycle-test.onboarding' }) });
    expect(row!.anchors).toEqual({ first_day: '2026-11-16', last_day: '2026-12-18' });
  });

  it('accepts an instant as an anchor and refuses a due rule that names an anchor or an item the run does not have', async () => {
    const w = await world();
    const instant = await openChecklist(w.t.ctx, {
      definition: { ...DEFINITION, items: [DEFINITION.items[0]!].map(item => ({ ...item, due: { anchor: 'first_day', rule: after(1) } })) },
      origin: { area: 'journeys', ref: 'run-2' },
      anchors: { first_day: Instant.parse('2026-11-16T12:00:00Z') },
      subject: { kind: testSubjectKind, id: newId(), relationshipId: w.newcomer.relationshipId },
    });
    expect(instant.tasks[0]!.dueOn).toBe('2026-11-17');
    const base = { origin: { area: 'journeys', ref: 'x' }, anchors: { first_day: FIRST_DAY }, subject: { kind: testSubjectKind, id: newId(), relationshipId: w.newcomer.relationshipId } };
    const item = DEFINITION.items[0]!;
    await expect(openChecklist(w.t.ctx, { ...base, definition: { ...DEFINITION, items: [{ ...item, due: { anchor: 'nope', rule: after(1) } }] } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.template.item.unknown_anchor' } });
    await expect(openChecklist(w.t.ctx, { ...base, definition: { ...DEFINITION, items: [{ ...item, due: { afterItem: 'ghost', rule: after(1) } }] } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.template.item.unknown_due_item' } });
    await expect(openChecklist(w.t.ctx, { ...base, anchors: {}, definition: DEFINITION })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.anchors_required' } });
  });

  it('counts an afterItem due rule from the day the other item is done, and from the day it is waived', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const { started, byKey } = await open(w);
    expect((await dueOf(w, started.listId)).check_in).toBeNull();
    await completeTask(w.newcomerUser.ctx, { taskId: byKey('briefing').taskId, evidence: confirm });
    const today = LocalDate.parse(TEST_NOW.toString().slice(0, 10));
    const view = await checklist(w.adminUser.ctx, { listId: started.listId });
    const checkIn = view.tasks.find(item => item.key === 'check_in')!;
    expect(checkIn.dueOn).not.toBeNull();
    expect(checkIn.waitingOn).toEqual([]);
    expect(checkIn.dueOn! >= today).toBe(true);
  });

  it('opens a template version\'s Checklist as before (the plain anchor)', async () => {
    const w = await world();
    const { started } = await open(w);
    const rows = await w.t.db.select().from(task).where(eq(task.listId, started.listId));
    expect(rows.every(row => row.origin === 'planned' && row.originalDueOn === row.dueOn)).toBe(true);
  });
});

describe('addTasks', () => {
  it('adds ad hoc Tasks with a reason, tells their owners, and keeps them apart from the planned ones', async () => {
    const w = await world();
    const { started } = await open(w);
    const items = [{ key: 'parking', title: 'Arrange parking', owner: { kind: 'line_manager', level: 1 }, due: { anchor: 'first_day', rule: after(4) }, evidence: { kind: 'none' } }] as const;
    await expect(addTasks(w.t.ctx, { listId: started.listId, items, reason: ' ' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.reason_required' } });
    await expect(addTasks(w.t.ctx, { listId: started.listId, items: [{ ...items[0], key: 'equipment' }], reason: 'Duplicate' }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    const added = await expectAuditEvent(w.t, { action: 'tasks.task_list.tasks_added', subject: { kind: 'task_list', id: started.listId } }, () =>
      addTasks(w.t.ctx, { listId: started.listId, items, reason: 'The newcomer drives to work' }, { expectedVersion: 1 }));
    expect(added.tasks).toEqual([expect.objectContaining({ key: 'parking', dueOn: '2026-11-20' })]);
    const view = await checklist(w.adminUser.ctx, { listId: started.listId });
    expect(view.progress.total).toBe(6);
    const parking = view.tasks.find(item => item.key === 'parking')!;
    expect(parking).toMatchObject({ origin: 'added', addedReason: 'The newcomer drives to work' });
    expect(view.tasks.find(item => item.key === 'equipment')).toMatchObject({ origin: 'planned', addedReason: null });
    expect((await pendingTasks(w.managerUser.ctx, {})).map(item => item.title)).toContain('Arrange parking');
  });
});

describe('reschedule', () => {
  it('says what moves in a dry run and changes nothing, then moves the Tasks that count from the anchor and keeps their first due day', async () => {
    const w = await world();
    const { started } = await open(w);
    const before = await dueOf(w, started.listId);
    const audits = (await auditEventsOf(w.t)).length;
    const later = LocalDate.parse('2026-11-23');
    const dry = await reschedule(w.t.ctx, { listId: started.listId, anchors: { first_day: later }, dryRun: true });
    expect(dry).toMatchObject({ dryRun: true, version: 1 });
    expect(dry.moves.map(move => [move.key, move.from, move.to])).toEqual([
      ['equipment', '2026-11-14', '2026-11-21'],
      ['buddy_meeting', '2026-11-19', '2026-11-26'],
      ['briefing', '2026-11-17', '2026-11-24'],
    ]);
    expect(await dueOf(w, started.listId)).toEqual(before);
    expect((await auditEventsOf(w.t)).length).toBe(audits);
    const [listRow] = await w.t.db.select().from(taskList).where(eq(taskList.id, started.listId));
    expect(listRow!.version).toBe(1);
    expect((await previewReschedule(w.adminUser.ctx, { listId: started.listId, anchors: { first_day: later } })).moves).toHaveLength(3);

    const done = await expectAuditEvent(w.t, { action: 'tasks.task_list.rescheduled', subject: { kind: 'task_list', id: started.listId } }, () =>
      reschedule(w.t.ctx, { listId: started.listId, anchors: { first_day: later }, dryRun: false }, { expectedVersion: 1 }));
    expect(done).toMatchObject({ dryRun: false, version: 2 });
    expect(done.moves).toHaveLength(3);
    expect(await dueOf(w, started.listId)).toMatchObject({ equipment: '2026-11-21', briefing: '2026-11-24', exit_interview: '2026-12-17' });
    const rows = await w.t.db.select().from(task).where(and(eq(task.listId, started.listId), eq(task.itemKey, 'equipment')));
    expect(rows[0]).toMatchObject({ dueOn: '2026-11-21', originalDueOn: '2026-11-14' });
    await expect(reschedule(w.t.ctx, { listId: started.listId, anchors: { nope: later }, dryRun: true })).rejects.toMatchObject({ details: { rule: 'tasks.unknown_anchor' } });
  });

  it('leaves a closed Task where it was', async () => {
    const w = await world();
    const { started, byKey } = await open(w);
    await completeTask(w.newcomerUser.ctx, { taskId: byKey('briefing').taskId, evidence: confirm });
    const result = await reschedule(w.t.ctx, { listId: started.listId, anchors: { first_day: LocalDate.parse('2026-11-23') }, dryRun: false });
    expect(result.moves.map(move => move.key)).not.toContain('briefing');
    expect((await dueOf(w, started.listId)).briefing).toBe('2026-11-17');
  });
});

describe('bindParticipant', () => {
  it('sends the open Tasks of a role to the person bound after the start, who is told', async () => {
    const w = await world();
    const { started, byKey } = await open(w);
    expect(byKey('buddy_meeting').owners.map(owner => owner.personId)).not.toContain(w.buddy.personId);
    expect(await pendingTaskCount(w.buddyUser.ctx, {})).toBe(0);
    await expect(bindParticipant(w.t.ctx, { listId: started.listId, role: 'buddy', personId: newId() })).rejects.toMatchObject({ details: { rule: 'tasks.unknown_person' } });
    const bound = await expectAuditEvent(w.t, { action: 'tasks.task_list.participant_bound', subject: { kind: 'task_list', id: started.listId } }, () =>
      bindParticipant(w.t.ctx, { listId: started.listId, role: 'buddy', personId: w.buddy.personId }, { expectedVersion: 1 }));
    expect(bound.tasks.find(item => item.key === 'buddy_meeting')!.owners).toEqual([{ personId: w.buddy.personId, userId: null }]);
    expect((await pendingTasks(w.buddyUser.ctx, {})).map(item => item.taskId)).toEqual([byKey('buddy_meeting').taskId]);
    expect((await myNotifications(w.buddyUser.ctx, {})).items.map(item => item.type)).toContain('tasks.task_assigned');
    await completeTask(w.buddyUser.ctx, { taskId: byKey('buddy_meeting').taskId });
  });
});

describe('waiveTask and cancelTask', () => {
  it('closes a Task as waived or cancelled, distinct from done, and lets the Tasks that waited for it go on', async () => {
    const w = await world();
    const { started, byKey } = await open(w);
    const heard: string[] = [];
    perTest.push(subscribe(taskWaived, {
      name: 'lifecycle-test.heard',
      async handle(_ctx, event) {
        heard.push(event.data.itemKey);
      },
    }));
    const briefing = byKey('briefing').taskId;
    await expect(waiveTask(w.t.ctx, { taskId: briefing, reasonClass: 'nonsense' as never, note: 'x' })).rejects.toMatchObject({ details: { rule: 'tasks.waiver_reason_class' } });
    await expect(waiveTask(w.t.ctx, { taskId: briefing, reasonClass: 'held_outside', note: ' ' })).rejects.toMatchObject({ details: { rule: 'tasks.note_required' } });
    await expect(waiveTask(w.newcomerUser.ctx, { taskId: briefing, reasonClass: 'held_outside', note: 'Done on site' })).rejects.toMatchObject({ code: 'no_access' });
    const waived = await expectAuditEvent(w.t, { action: 'tasks.task.waived', subject: { kind: 'task', id: briefing } }, () =>
      waiveTask(w.managerUser.ctx, { taskId: briefing, reasonClass: 'held_outside', note: 'Held at the plant last week' }, { expectedVersion: 1 }));
    expect(waived).toMatchObject({ state: 'waived', version: 2, listState: 'open' });
    const detail = await taskDetail(w.adminUser.ctx, { taskId: briefing });
    expect(detail).toMatchObject({ state: 'waived', closure: { reasonClass: 'held_outside', note: 'Held at the plant last week' } });
    expect(detail.evidence).toBeNull();
    await expect(completeTask(w.newcomerUser.ctx, { taskId: briefing, evidence: confirm })).rejects.toMatchObject({ details: { rule: 'tasks.task_not_open' } });
    const view = await checklist(w.adminUser.ctx, { listId: started.listId });
    expect(view.tasks.find(item => item.key === 'check_in')!.waitingOn).toEqual([]);
    expect(view.tasks.find(item => item.key === 'check_in')!.dueOn).not.toBeNull();
    await drainOutbox(w.t.ctx);
    expect(heard).toEqual(['briefing']);

    const equipment = byKey('equipment').taskId;
    await expect(cancelTask(w.t.ctx, { taskId: equipment, reason: '' })).rejects.toMatchObject({ details: { rule: 'tasks.reason_required' } });
    const cancelled = await expectAuditEvent(w.t, { action: 'tasks.task.cancelled', subject: { kind: 'task', id: equipment } }, () =>
      cancelTask(w.t.ctx, { taskId: equipment, reason: 'The newcomer brings their own notebook' }));
    expect(cancelled.state).toBe('cancelled');
    expect((await taskDetail(w.adminUser.ctx, { taskId: equipment })).closure).toMatchObject({ reasonClass: null, note: 'The newcomer brings their own notebook' });
  });

  it('is done when every Task is done, waived or cancelled', async () => {
    const w = await world();
    const { started, byKey } = await open(w, {
      definition: { ...DEFINITION, items: DEFINITION.items.slice(0, 2).map(item => ({ ...item, owner: { kind: 'profile_holders', profile: 'administrator' } as const, evidence: { kind: 'none' } as const })) },
    });
    await waiveTask(w.t.ctx, { taskId: byKey('equipment').taskId, reasonClass: 'not_applicable', note: 'Remote worker' });
    const finish = await cancelTask(w.t.ctx, { taskId: byKey('buddy_meeting').taskId, reason: 'No buddy scheme' });
    expect(finish.listState).toBe('done');
    const events = await w.t.db.select({ type: outboxEvent.type }).from(outboxEvent).where(eq(outboxEvent.organizationId, w.t.organization.id));
    expect(events.filter(item => item.type === 'tasks.taskList.completed.v1')).toHaveLength(1);
    expect((await checklist(w.adminUser.ctx, { listId: started.listId })).state).toBe('done');
  });
});

describe('record evidence', () => {
  const RECORD_DEFINITION: ChecklistDefinition = {
    key: 'lifecycle-test.delivery',
    name: 'Delivery',
    items: [{ key: 'handover', title: 'Hand over the equipment', owner: { kind: 'participant', role: 'newcomer' }, evidence: { kind: 'record', recordKind: 'lifecycle-test.delivery' } }],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  };

  it('refuses a record kind nobody registered, then lets the registered check decide', async () => {
    const w = await world();
    await expect(open(w, { definition: RECORD_DEFINITION })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.record_kind_unregistered' } });
    const asked: string[] = [];
    perTest.push(registerRecordEvidence('lifecycle-test.delivery', async (_ctx, question) => {
      asked.push(question.ref);
      if (question.ref === 'missing') return { ready: false, rule: 'evidence_not_found' };
      return question.personId === w.newcomer.personId ? { ready: true } : { ready: false, rule: 'evidence_other_person' };
    }));
    expect(() => registerRecordEvidence('lifecycle-test.delivery', async () => ({ ready: true }))).toThrow(TypeError);
    expect(() => registerRecordEvidence('Not a kind', async () => ({ ready: true }))).toThrow(TypeError);
    const { byKey } = await open(w, { definition: RECORD_DEFINITION });
    const taskId = byKey('handover').taskId;
    const evidence = (ref: string) => ({ kind: 'record', recordKind: 'lifecycle-test.delivery', ref }) as const;
    await expect(completeTask(w.newcomerUser.ctx, { taskId, evidence: evidence('missing') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'tasks.evidence_not_found' } });
    await expect(completeTask(w.newcomerUser.ctx, { taskId, evidence: { kind: 'record', recordKind: 'lifecycle-test.other', ref: 'a' } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.evidence_kind' } });
    await expect(completeTask(w.newcomerUser.ctx, { taskId })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'tasks.evidence_required' } });
    const done = await completeTask(w.newcomerUser.ctx, { taskId, evidence: evidence('delivery-9') });
    expect(done.state).toBe('done');
    expect(asked).toEqual(['missing', 'delivery-9']);
    expect((await taskDetail(w.newcomerUser.ctx, { taskId })).evidence).toEqual(evidence('delivery-9'));
  });
});

describe('completeOnBehalf', () => {
  it('completes the Task of an owner without a Host User, recorded as done on their behalf', async () => {
    const w = await world();
    const { byKey } = await open(w);
    const briefing = byKey('briefing').taskId;
    await expect(completeOnBehalf(w.managerUser.ctx, { taskId: briefing, evidence: confirm, forPersonId: w.newcomer.personId, note: 'On paper' })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(completeOnBehalf(w.adminUser.ctx, { taskId: briefing, evidence: confirm, forPersonId: w.newcomer.personId, note: ' ' })).rejects.toMatchObject({ details: { rule: 'tasks.note_required' } });
    await expect(completeOnBehalf(w.adminUser.ctx, { taskId: briefing, evidence: confirm, forPersonId: newId(), note: 'On paper' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'tasks.not_an_owner' } });
    // the newcomer has a Host User here, so the Task is theirs to complete
    await expect(completeOnBehalf(w.adminUser.ctx, { taskId: briefing, evidence: confirm, forPersonId: w.newcomer.personId, note: 'On paper' })).rejects.toMatchObject({ details: { rule: 'tasks.owner_has_login' } });
  });

  it('records who completed it and for whom, with the note', async () => {
    const w = await world();
    const plantWorker = w.t.people.addRelationship({ name: 'Paulo Plant', legalEntityId: (await testLegalEntities(w.t, 1))[0]!, start: START });
    const { byKey } = await open(w, {
      participants: { newcomer: [{ personId: plantWorker.personId, userId: null }] },
    });
    const briefing = byKey('briefing').taskId;
    expect(byKey('briefing').owners).toEqual([{ personId: plantWorker.personId, userId: null }]);
    const done = await expectAuditEvent(w.t, { action: 'tasks.task.completed_on_behalf', subject: { kind: 'task', id: briefing } }, () =>
      completeOnBehalf(w.adminUser.ctx, { taskId: briefing, evidence: confirm, forPersonId: plantWorker.personId, note: 'Signed printout, shift briefing' }, { expectedVersion: 1 }));
    expect(done.state).toBe('done');
    const detail = await taskDetail(w.adminUser.ctx, { taskId: briefing });
    expect(detail).toMatchObject({ state: 'done', onBehalfOf: { personId: plantWorker.personId, name: 'Paulo Plant', note: 'Signed printout, shift briefing' } });
  });
});

describe('a hidden Checklist', () => {
  it('shows in no Inbox and sends nothing until it is released', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const { started, byKey } = await open(w, {
      hidden: true,
      definition: { ...DEFINITION, items: [{ ...DEFINITION.items[0]!, due: { anchor: 'first_day', rule: before(40) } }, ...DEFINITION.items.slice(1)] },
      participants: { newcomer: [{ personId: w.newcomer.personId, userId: 'newcomer' }] },
    });
    const overdue = async () => (await myNotifications(w.managerUser.ctx, {})).items.filter(item => item.type === 'tasks.task_overdue');
    expect(await pendingTaskCount(w.managerUser.ctx, {})).toBe(0);
    expect(await pendingTaskCount(w.newcomerUser.ctx, {})).toBe(0);
    expect((await myNotifications(w.managerUser.ctx, {})).items.map(item => item.type)).not.toContain('tasks.task_assigned');
    await expect(checklist(w.managerUser.ctx, { listId: started.listId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(completeTask(w.newcomerUser.ctx, { taskId: byKey('briefing').taskId, evidence: confirm })).rejects.toMatchObject({ details: { rule: 'tasks.list_hidden' } });
    await runDue(w.t.ctx, {});
    expect(await overdue()).toHaveLength(0);

    await expect(releaseChecklist(w.t.ctx, { listId: started.listId }, { expectedVersion: 9 })).rejects.toMatchObject({ code: 'version_conflict' });
    const released = await expectAuditEvent(w.t, { action: 'tasks.task_list.released', subject: { kind: 'task_list', id: started.listId } }, () =>
      releaseChecklist(w.t.ctx, { listId: started.listId }, { expectedVersion: 1 }));
    expect(released.version).toBe(2);
    expect(await pendingTaskCount(w.managerUser.ctx, {})).toBeGreaterThan(0);
    expect((await pendingTasks(w.newcomerUser.ctx, {})).map(item => item.taskId)).toEqual([byKey('briefing').taskId]);
    expect((await myNotifications(w.managerUser.ctx, {})).items.map(item => item.type)).toContain('tasks.task_assigned');
    expect(await checklist(w.managerUser.ctx, { listId: started.listId })).toMatchObject({ hidden: false });
    await runDue(w.t.ctx, {});
    expect(await overdue()).toHaveLength(1);
    await expect(releaseChecklist(w.t.ctx, { listId: started.listId })).rejects.toMatchObject({ details: { rule: 'tasks.list_not_hidden' } });
  });
});
