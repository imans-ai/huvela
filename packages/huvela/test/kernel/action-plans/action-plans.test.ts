/**
 * The `action-plans` kernel module through its entry point (ADR 0172), with a fake Origin Kind
 * whose visibility predicate lets through the origin references a test names, and a fake summary
 * source standing for safety's Actions: draft, activation with its guard, actions backed by Tasks,
 * Plan Updates, each closing outcome, the shared view, typed errors, audit events, the event and
 * version conflicts. The access cases are a table at the end.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type ActionSummary, type ActivationRefusal, type OriginKind, actionOwners, activatePlan, addAction, closePlan, completeAction, draftPlan, dropAction, myActions, plan, plans,
  recordPlanUpdate, registerActionSummarySource, registerOriginKind, rescheduleAction,
} from '../../../server/kernel/action-plans';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { mergeRepoints } from '../../../server/kernel/people-port';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { registerDefaults } from '../../../server/kernel/seeding';
import { completeTask, pendingTasks } from '../../../server/kernel/tasks';
import { task } from '../../../server/kernel/tasks/schema';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, expectAuditEvent, linkFor, recordTestAuditEvent, testLegalEntities } from '../../support';

const START = LocalDate.parse('2020-01-02');
const DUE = LocalDate.parse('2026-12-15');
const LATER = LocalDate.parse('2027-01-20');
const MANAGE = 'huvela.test_findings.manage';
const ORIGIN = 'example.finding';

const perTest: (() => void)[] = [];
afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
});

interface Fake {
  /** The origin references the predicate lets through, for the Host Users it names. */
  readonly visibleRefs: string[];
  readonly viewers: Set<string>;
  /** What the guard answers; `null` lets activation through. */
  guard: ActivationRefusal | null;
}

function fakeOrigin(options: { taskCompletesAction?: boolean; code?: string } = {}): Fake {
  const fake: Fake = { visibleRefs: [], viewers: new Set(), guard: null };
  const kind: OriginKind = {
    code: options.code ?? ORIGIN,
    labelKey: 'huvela.example.finding',
    managePermission: MANAGE,
    visible: (ctx, columns) => {
      const viewer = ctx.actor.kind === 'user' && fake.viewers.has(ctx.actor.userId);
      return viewer && fake.visibleRefs.length > 0 ? inArray(columns.originRef, fake.visibleRefs) : false;
    },
    dataClass: 'employment',
    activationGuard: () => fake.guard,
    retention: 'example.findings',
    href: row => `/huvela/example/findings/${row.originRef}`,
    ...(options.taskCompletesAction === undefined ? {} : { taskCompletesAction: options.taskCompletesAction }),
  };
  perTest.push(registerOriginKind(kind));
  return fake;
}

interface World {
  readonly t: TestContext;
  readonly fake: Fake;
  /** Holds the Origin Kind's Permission. */
  readonly manager: TestContext;
  readonly managerPerson: Id;
  /** Owns the plans the tests draft, without the Permission. */
  readonly owner: TestContext;
  readonly ownerPerson: Id;
  /** Owns actions. */
  readonly doer: TestContext;
  readonly doerPerson: Id;
  /** Sees through the predicate, without the Permission. */
  readonly reader: TestContext;
  /** Neither. */
  readonly outsider: TestContext;
}

async function user(t: TestContext, id: string, personId: Id | null, permissions: readonly `${string}.${string}.${string}`[] = ['huvela.tasks.use']): Promise<TestContext> {
  const ctx = await t.asUser({ id, name: id }, { permissions });
  if (personId) await linkFor(t, ctx, personId);
  return ctx;
}

async function world(options: { taskCompletesAction?: boolean } = {}): Promise<World> {
  perTest.push(registerDefaults('access', accessDefaults));
  const fake = fakeOrigin(options);
  const t = await createTestContext({ permissions: 'all' });
  const [le] = await testLegalEntities(t, 1);
  const person = (name: string) => t.people.addRelationship({ name, legalEntityId: le!, start: START }).personId;
  const managerPerson = person('Marta Manager');
  const ownerPerson = person('Otávio Owner');
  const doerPerson = person('Diana Doer');
  const readerPerson = person('Rui Reader');
  const outsiderPerson = person('Olga Outsider');
  const manager = await user(t, 'manager', managerPerson, ['huvela.tasks.use', MANAGE]);
  const reader = await user(t, 'reader', readerPerson);
  fake.viewers.add(manager.session.user.id);
  fake.viewers.add(reader.session.user.id);
  return {
    t,
    fake,
    manager,
    managerPerson,
    owner: await user(t, 'owner', ownerPerson),
    ownerPerson,
    doer: await user(t, 'doer', doerPerson),
    doerPerson,
    reader,
    outsider: await user(t, 'outsider', outsiderPerson),
  };
}

let refs = 0;

/** A plan drafted by the manager, visible through the predicate; owned by the owner. */
async function drafted(w: World) {
  refs += 1;
  const originRef = `finding-${refs}`;
  w.fake.visibleRefs.push(originRef);
  const status = await draftPlan(w.manager.ctx, {
    originKind: ORIGIN,
    originRef,
    title: 'Clarify the shift handover',
    scope: { kind: 'organization' },
    ownerPersonId: w.ownerPerson,
    dueOn: LATER,
  });
  return { ...status, originRef };
}

async function active(w: World) {
  const draft = await drafted(w);
  const action = await addAction(w.manager.ctx, { planId: draft.planId, title: 'Write the handover checklist', ownerPersonId: w.doerPerson, dueOn: DUE }, { expectedVersion: draft.version });
  const activated = await activatePlan(w.manager.ctx, { planId: draft.planId }, { expectedVersion: draft.version + 1 });
  return { ...activated, originRef: draft.originRef, action };
}

async function eventsOf(t: TestContext, planId: Id) {
  return t.db.select({ type: outboxEvent.type, data: outboxEvent.data }).from(outboxEvent)
    .where(and(eq(outboxEvent.organizationId, t.ctx.organization.id), eq(outboxEvent.type, 'action-plans.plan.changed.v1'), eq(outboxEvent.subjectId, planId)));
}

describe('registerOriginKind and registerActionSummarySource', () => {
  it('refuses malformed codes, a code registered twice, an unknown Permission shape and an unknown Data Class', () => {
    const base: OriginKind = {
      code: 'example.other', labelKey: 'x', managePermission: MANAGE, visible: () => true, dataClass: 'employment', activationGuard: () => null, retention: 'example.findings', href: () => '/huvela/x',
    };
    expect(() => registerOriginKind({ ...base, code: 'Example.Other' })).toThrow(TypeError);
    expect(() => registerOriginKind({ ...base, managePermission: 'test.manage.x' as never })).toThrow(TypeError);
    expect(() => registerOriginKind({ ...base, dataClass: 'nonsense' as never })).toThrow(TypeError);
    perTest.push(registerOriginKind(base));
    expect(() => registerOriginKind(base)).toThrow(/twice/);
    const source = { key: 'example.actions', labelKey: 'x', summaries: async () => [] };
    expect(() => registerActionSummarySource({ ...source, key: 'example' })).toThrow(TypeError);
    perTest.push(registerActionSummarySource(source));
    expect(() => registerActionSummarySource(source)).toThrow(/twice/);
  });
});

describe('draftPlan', () => {
  it('drafts a plan of a registered Origin Kind, audits it and publishes the change with references only', async () => {
    const w = await world();
    const draft = await expectAuditEvent(w.t, { action: 'action-plans.plan.drafted', subject: { kind: 'action_plan' } }, () => drafted(w));
    expect(draft).toMatchObject({ state: 'draft', version: 1 });
    const view = await plan(w.manager.ctx, { planId: draft.planId });
    expect(view).toMatchObject({
      originKind: ORIGIN,
      originRef: draft.originRef,
      href: `/huvela/example/findings/${draft.originRef}`,
      title: 'Clarify the shift handover',
      scope: { kind: 'organization' },
      owner: { personId: w.ownerPerson, name: 'Otávio Owner' },
      state: 'draft',
      access: 'manage',
      can: { activate: true, addAction: true, recordUpdate: false, close: true },
    });
    const [event] = await eventsOf(w.t, draft.planId);
    expect(event!.data).toEqual({ planId: draft.planId, originKind: ORIGIN, originRef: draft.originRef, state: 'draft' });
  });

  it('refuses an unregistered Origin Kind, a plan the drafter would not see, an unknown owner and a missing title', async () => {
    const w = await world();
    const base = { originKind: ORIGIN, originRef: 'hidden-ref', title: 'A plan', scope: { kind: 'organization' } as const, ownerPersonId: w.ownerPerson };
    await expect(draftPlan(w.manager.ctx, { ...base, originKind: 'example.unknown' })).rejects.toMatchObject({ code: 'unsupported', details: { rule: 'action-plans.origin_kind_unregistered' } });
    await expect(draftPlan(w.manager.ctx, base)).rejects.toMatchObject({ code: 'no_permission' });
    w.fake.visibleRefs.push('hidden-ref');
    await expect(draftPlan(w.reader.ctx, base)).rejects.toMatchObject({ code: 'no_permission' });
    await expect(draftPlan(w.manager.ctx, { ...base, ownerPersonId: '019a0000-0000-7000-8000-000000000001' as Id })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'action-plans.unknown_person' } });
    await expect(draftPlan(w.manager.ctx, { ...base, title: '  ' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'action-plans.title_required' } });
    expect((await plans(w.manager.ctx, { status: 'all' })).items).toEqual([]);
  });

  it('lets the owner it names draft a plan without the Permission, and takes a Legal Entity scope with its time zone', async () => {
    const w = await world();
    const [le] = await testLegalEntities(w.t, 1);
    const draft = await draftPlan(w.owner.ctx, {
      originKind: ORIGIN, originRef: 'own-plan', title: 'My own plan', scope: { kind: 'legal_entity', legalEntityId: le! }, ownerPersonId: w.ownerPerson,
    });
    expect(await plan(w.owner.ctx, { planId: draft.planId })).toMatchObject({ access: 'manage', scope: { kind: 'legal_entity', legalEntityId: le } });
    await expect(draftPlan(w.owner.ctx, {
      originKind: ORIGIN, originRef: 'x', title: 'Bad scope', scope: { kind: 'legal_entity', legalEntityId: '019a0000-0000-7000-8000-000000000002' as Id }, ownerPersonId: w.ownerPerson,
    })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'action-plans.unknown_legal_entity' } });
  });
});

describe('activatePlan', () => {
  it('runs the Origin Kind\'s guard in the activating transaction: a refusal carries the area\'s copy and changes nothing', async () => {
    const w = await world();
    const draft = await drafted(w);
    w.fake.guard = { i18nKey: 'huvela.example.errors.representatives_required', params: { missing: 'union' } };
    await expect(activatePlan(w.manager.ctx, { planId: draft.planId }, { expectedVersion: draft.version })).rejects.toMatchObject({
      code: 'domain_rule_violated', i18nKey: 'huvela.example.errors.representatives_required', params: { missing: 'union' }, details: { rule: 'action-plans.activation_refused' },
    });
    expect((await plan(w.manager.ctx, { planId: draft.planId })).state).toBe('draft');
    w.fake.guard = null;
    const activated = await expectAuditEvent(w.t, {
      action: 'action-plans.plan.activated', subject: { kind: 'action_plan', id: draft.planId }, changed: [{ field: 'action_plans_plan.state', from: 'draft', to: 'active' }],
    }, () => activatePlan(w.manager.ctx, { planId: draft.planId }, { expectedVersion: draft.version }));
    expect(activated).toMatchObject({ state: 'active', version: draft.version + 1 });
    await expect(activatePlan(w.manager.ctx, { planId: draft.planId }, { expectedVersion: activated.version })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'action-plans.not_draft' } });
  });

  it('refuses a stale version', async () => {
    const w = await world();
    const draft = await drafted(w);
    await expect(activatePlan(w.manager.ctx, { planId: draft.planId }, { expectedVersion: draft.version + 3 })).rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('actions backed by Tasks', () => {
  it('holds an action\'s Task back while the plan is a draft and gives it to its owner on activation', async () => {
    const w = await world();
    const draft = await drafted(w);
    const action = await expectAuditEvent(w.t, { action: 'action-plans.action.added', subject: { kind: 'action_plan_action' } }, () =>
      addAction(w.manager.ctx, { planId: draft.planId, title: 'Write the handover checklist', ownerPersonId: w.doerPerson, dueOn: DUE }, { expectedVersion: draft.version }));
    expect(action).toMatchObject({ state: 'open', dueOn: DUE });
    expect(await pendingTasks(w.doer.ctx, {})).toEqual([]);
    await activatePlan(w.manager.ctx, { planId: draft.planId }, { expectedVersion: draft.version + 1 });
    const [task] = await pendingTasks(w.doer.ctx, {});
    expect(task).toMatchObject({ taskId: action.taskId, title: 'Write the handover checklist', dueOn: DUE });
  });

  it('completes the action when its owner completes the Task from the Inbox', async () => {
    const w = await world();
    const { planId, action } = await active(w);
    await completeTask(w.doer.ctx, { taskId: action.taskId, evidence: { kind: 'none' } });
    await drainOutbox(w.t.ctx);
    const view = await plan(w.manager.ctx, { planId });
    expect(view.actions[0]).toMatchObject({ state: 'done', taskDone: true });
    expect(view.progress).toEqual({ open: 0, overdue: 0, done: 1, dropped: 0 });
  });

  it('keeps the action open when its Origin Kind says a Task does not complete it', async () => {
    const w = await world({ taskCompletesAction: false });
    const { planId, action } = await active(w);
    await completeTask(w.doer.ctx, { taskId: action.taskId, evidence: { kind: 'none' } });
    await drainOutbox(w.t.ctx);
    await drainOutbox(w.t.ctx);
    const view = await plan(w.manager.ctx, { planId });
    expect(view.actions[0]).toMatchObject({ state: 'open', taskDone: true, can: { complete: true } });
    const done = await completeAction(w.manager.ctx, { actionId: action.actionId }, { expectedVersion: view.actions[0]!.version });
    expect(done.state).toBe('done');
  });

  it('lets the action owner complete it in the plan, which completes their Task', async () => {
    const w = await world();
    const { action } = await active(w);
    const done = await expectAuditEvent(w.t, {
      action: 'action-plans.action.completed', subject: { kind: 'action_plan_action', id: action.actionId }, changed: [{ field: 'action_plans_action.state', from: 'open', to: 'done' }],
    }, () => completeAction(w.doer.ctx, { actionId: action.actionId }, { expectedVersion: action.version }));
    expect(done).toMatchObject({ state: 'done', version: action.version + 1 });
    expect(await pendingTasks(w.doer.ctx, {})).toEqual([]);
    await drainOutbox(w.t.ctx);
    await expect(completeAction(w.doer.ctx, { actionId: action.actionId }, { expectedVersion: done.version })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'action-plans.action_closed' } });
  });

  it('reschedules an action and its Task, keeping the first due date; refuses a stale version and a date in the past', async () => {
    const w = await world();
    const { planId, action } = await active(w);
    await expect(rescheduleAction(w.manager.ctx, { actionId: action.actionId, dueOn: LATER }, { expectedVersion: action.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(rescheduleAction(w.manager.ctx, { actionId: action.actionId, dueOn: LocalDate.parse('2020-01-01') }, { expectedVersion: action.version })).rejects.toMatchObject({ details: { rule: 'action-plans.due_in_past' } });
    await expect(rescheduleAction(w.doer.ctx, { actionId: action.actionId, dueOn: LATER }, { expectedVersion: action.version })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'action-plans.not_managed' } });
    const moved = await expectAuditEvent(w.t, {
      action: 'action-plans.action.rescheduled', reason: 'The supplier is late', changed: [{ field: 'action_plans_action.due_on', from: DUE, to: LATER }],
    }, () => rescheduleAction(w.manager.ctx, { actionId: action.actionId, dueOn: LATER, reason: 'The supplier is late' }, { expectedVersion: action.version }));
    expect(moved.dueOn).toBe(LATER);
    expect((await plan(w.manager.ctx, { planId })).actions[0]).toMatchObject({ dueOn: LATER, originalDueOn: DUE });
    const [task] = await pendingTasks(w.doer.ctx, {});
    expect(task!.dueOn).toBe(LATER);
  });

  it('drops an action with a reason and cancels its Task', async () => {
    const w = await world();
    const { planId, action } = await active(w);
    await expect(dropAction(w.manager.ctx, { actionId: action.actionId, reason: ' ' }, { expectedVersion: action.version })).rejects.toMatchObject({ details: { rule: 'action-plans.reason_required' } });
    await expectAuditEvent(w.t, { action: 'action-plans.action.dropped', reason: 'Replaced by the new rota' }, () =>
      dropAction(w.manager.ctx, { actionId: action.actionId, reason: 'Replaced by the new rota' }, { expectedVersion: action.version }));
    expect((await plan(w.manager.ctx, { planId })).actions[0]).toMatchObject({ state: 'dropped', dropReason: 'Replaced by the new rota' });
    expect(await pendingTasks(w.doer.ctx, {})).toEqual([]);
    const [row] = await w.t.db.select({ state: task.state }).from(task).where(eq(task.id, action.taskId));
    expect(row!.state).toBe('cancelled');
  });
});

describe('recordPlanUpdate', () => {
  it('records Plan Updates on an active plan, newest first, by the manager or the owner; not on a draft', async () => {
    const w = await world();
    const draft = await drafted(w);
    await expect(recordPlanUpdate(w.manager.ctx, { planId: draft.planId, status: 'on_track', note: 'Started' }, { expectedVersion: draft.version })).rejects.toMatchObject({ details: { rule: 'action-plans.not_active' } });
    const activated = await activatePlan(w.manager.ctx, { planId: draft.planId }, { expectedVersion: draft.version });
    const first = await expectAuditEvent(w.t, { action: 'action-plans.update.recorded', changed: [{ field: 'action_plans_update.status', to: 'on_track' }] }, () =>
      recordPlanUpdate(w.manager.ctx, { planId: draft.planId, status: 'on_track', note: 'The first meeting was held' }, { expectedVersion: activated.version }));
    await expect(recordPlanUpdate(w.owner.ctx, { planId: draft.planId, status: 'at_risk', note: 'Stale' }, { expectedVersion: activated.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await recordPlanUpdate(w.owner.ctx, { planId: draft.planId, status: 'at_risk', note: 'Two teams have not started' }, { expectedVersion: first.version });
    await expect(recordPlanUpdate(w.reader.ctx, { planId: draft.planId, status: 'off_track', note: 'x' }, { expectedVersion: first.version + 1 })).rejects.toMatchObject({ code: 'no_access' });
    await expect(recordPlanUpdate(w.manager.ctx, { planId: draft.planId, status: 'on_track', note: '' }, { expectedVersion: first.version + 1 })).rejects.toMatchObject({ details: { rule: 'action-plans.note_required' } });
    const view = await plan(w.manager.ctx, { planId: draft.planId });
    expect(view.updates.map(item => [item.status, item.note, item.recordedBy?.name])).toEqual([
      ['at_risk', 'Two teams have not started', 'Otávio Owner'],
      ['on_track', 'The first meeting was held', 'Marta Manager'],
    ]);
    expect(view.latestStatus).toBe('at_risk');
  });
});

describe('closePlan', () => {
  it('completes a plan only once every action is closed', async () => {
    const w = await world();
    const { planId, version, action } = await active(w);
    await expect(closePlan(w.manager.ctx, { planId, outcome: 'completed' }, { expectedVersion: version })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'action-plans.open_actions' }, params: { count: '1' } });
    await completeAction(w.doer.ctx, { actionId: action.actionId }, { expectedVersion: action.version });
    const closed = await expectAuditEvent(w.t, { action: 'action-plans.plan.completed', changed: [{ field: 'action_plans_plan.state', from: 'active', to: 'completed' }] }, () =>
      closePlan(w.manager.ctx, { planId, outcome: 'completed' }, { expectedVersion: version }));
    expect(closed.state).toBe('completed');
    await expect(addAction(w.manager.ctx, { planId, title: 'Late', ownerPersonId: w.doerPerson, dueOn: DUE }, { expectedVersion: closed.version })).rejects.toMatchObject({ details: { rule: 'action-plans.plan_closed' } });
    const events = await eventsOf(w.t, planId);
    expect(events.map(item => (item.data as { state: string }).state).at(-1)).toBe('completed');
  });

  it('refuses not_pursued without a reason, and with one drops the open actions and shows the reason', async () => {
    const w = await world();
    const { planId, version } = await active(w);
    await expect(closePlan(w.manager.ctx, { planId, outcome: 'not_pursued' }, { expectedVersion: version })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'action-plans.reason_required' } });
    await expectAuditEvent(w.t, { action: 'action-plans.plan.not_pursued', reason: 'The rota changes next quarter anyway' }, () =>
      closePlan(w.manager.ctx, { planId, outcome: 'not_pursued', reason: 'The rota changes next quarter anyway' }, { expectedVersion: version }));
    const view = await plan(w.manager.ctx, { planId });
    expect(view).toMatchObject({ state: 'not_pursued', closeReason: 'The rota changes next quarter anyway', can: { close: false, addAction: false } });
    expect(view.actions[0]).toMatchObject({ state: 'dropped', can: { complete: false } });
    expect(await pendingTasks(w.doer.ctx, {})).toEqual([]);
  });

  it('cancels a draft (with or without a reason) and refuses to complete or not pursue one', async () => {
    const w = await world();
    const draft = await drafted(w);
    await expect(closePlan(w.manager.ctx, { planId: draft.planId, outcome: 'completed' }, { expectedVersion: draft.version })).rejects.toMatchObject({ details: { rule: 'action-plans.not_active' } });
    await expect(closePlan(w.manager.ctx, { planId: draft.planId, outcome: 'not_pursued', reason: 'x' }, { expectedVersion: draft.version })).rejects.toMatchObject({ details: { rule: 'action-plans.not_active' } });
    const cancelled = await expectAuditEvent(w.t, { action: 'action-plans.plan.cancelled' }, () =>
      closePlan(w.manager.ctx, { planId: draft.planId, outcome: 'cancelled' }, { expectedVersion: draft.version }));
    expect(cancelled.state).toBe('cancelled');
  });
});

describe('plans: the shared view', () => {
  it('lists only the rows the predicate lets through, with a summary source beside them, and filters by status, origin and words', async () => {
    const w = await world();
    const shown = await active(w);
    // The owner may draft a plan the predicate hides; the manager does not see it.
    await draftPlan(w.owner.ctx, { originKind: ORIGIN, originRef: 'hidden-ref', title: 'Hidden plan', scope: { kind: 'organization' }, ownerPersonId: w.ownerPerson });
    const summaries: ActionSummary[] = [
      { id: 'occ-1', title: 'Guard the press brake', state: 'open', stateLabelKey: 'huvela.example.states.open', open: true, ownerPersonId: w.managerPerson, dueOn: LocalDate.parse('2026-11-01'), overdue: true, href: '/huvela/example/actions/occ-1' },
      { id: 'occ-2', title: 'Replace the ladder', state: 'verified', stateLabelKey: 'huvela.example.states.verified', open: false, ownerPersonId: null, dueOn: null, overdue: false, href: '/huvela/example/actions/occ-2' },
    ];
    const asked: string[] = [];
    perTest.push(registerActionSummarySource({
      key: 'example.actions',
      labelKey: 'huvela.example.actions',
      summaries: async (ctx, filter) => {
        asked.push(filter.status);
        return ctx.can(MANAGE) ? summaries : [];
      },
    }));
    const page = await plans(w.manager.ctx, {});
    expect(page.items.map(row => [row.kind, row.title])).toEqual([
      ['summary', 'Guard the press brake'],
      ['plan', 'Clarify the shift handover'],
    ]);
    expect(page.items[0]).toMatchObject({ key: 'example.actions:occ-1', overdue: true, owner: { name: 'Marta Manager' }, href: '/huvela/example/actions/occ-1', access: null });
    expect(page.items[1]).toMatchObject({
      key: `plan:${shown.planId}`, origin: ORIGIN, originLabelKey: 'huvela.example.finding', state: 'active', stateLabelKey: 'huvela.action_plans.states.active',
      progress: { open: 1, overdue: 0, done: 0, dropped: 0 }, access: 'manage', href: `/huvela/example/findings/${shown.originRef}`,
    });
    expect((await plans(w.manager.ctx, { status: 'all' })).items.map(row => row.title)).toEqual(['Guard the press brake', 'Clarify the shift handover', 'Replace the ladder']);
    expect((await plans(w.manager.ctx, { origins: [ORIGIN] })).items.map(row => row.kind)).toEqual(['plan']);
    expect((await plans(w.manager.ctx, { q: 'ladder', status: 'all' })).total).toBe(1);
    expect((await plans(w.reader.ctx, {})).items.map(row => [row.kind, row.access])).toEqual([['plan', 'view']]);
    expect((await plans(w.outsider.ctx, {})).items).toEqual([]);
    expect(asked).toContain('open');
    expect(asked).toContain('all');
  });
});

describe('actionOwners', () => {
  it('finds people to own an action for whoever manages the plan, and for nobody else', async () => {
    const w = await world();
    const { planId } = await drafted(w);
    expect((await actionOwners(w.manager.ctx, { planId, text: 'Diana' })).items).toEqual([{ personId: w.doerPerson, displayName: 'Diana Doer' }]);
    expect((await actionOwners(w.owner.ctx, { planId, text: 'D' })).items).toEqual([]);
    await expect(actionOwners(w.reader.ctx, { planId, text: 'Diana' })).rejects.toMatchObject({ code: 'no_access' });
    await expect(actionOwners(w.outsider.ctx, { planId, text: 'Diana' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('myActions', () => {
  it('lists the viewer\'s own actions of plans that are no longer drafts, with overdue computed when read', async () => {
    const w = await world();
    const draft = await drafted(w);
    await addAction(w.manager.ctx, { planId: draft.planId, title: 'Not yet', ownerPersonId: w.doerPerson, dueOn: DUE }, { expectedVersion: draft.version });
    expect((await myActions(w.doer.ctx, {})).items).toEqual([]);
    const { planId } = await active(w);
    const mine = (await myActions(w.doer.ctx, {})).items;
    expect(mine).toEqual([expect.objectContaining({ planId, planTitle: 'Clarify the shift handover', title: 'Write the handover checklist', state: 'open', overdue: false })]);
    expect((await myActions(w.outsider.ctx, {})).items).toEqual([]);
  });
});

/**
 * Who reaches a plan, as data: for each viewer, how they reach an active plan with two actions (one
 * the doer's, one the manager's), how many actions they see, whether they see its Plan Updates and
 * whether a manager's command is open to them.
 */
const ACCESS_CASES = [
  { viewer: 'manager', access: 'manage', actions: 2, updates: 1, manages: true },
  { viewer: 'owner', access: 'manage', actions: 2, updates: 1, manages: true },
  { viewer: 'reader', access: 'view', actions: 2, updates: 1, manages: false },
  { viewer: 'doer', access: 'summary', actions: 1, updates: 0, manages: false },
  { viewer: 'outsider', access: null, actions: 0, updates: 0, manages: false },
] as const;

describe('access cases', () => {
  it.each(ACCESS_CASES)('$viewer reaches the plan as $access', async ({ viewer, access, actions, updates, manages }) => {
    const w = await world();
    const { planId, version } = await active(w);
    await addAction(w.manager.ctx, { planId, title: 'Brief the supervisors', ownerPersonId: w.managerPerson, dueOn: DUE }, { expectedVersion: version });
    await recordPlanUpdate(w.manager.ctx, { planId, status: 'on_track', note: 'Under way' }, { expectedVersion: version + 1 });
    const ctx = w[viewer].ctx;
    if (access === null) {
      await expect(plan(ctx, { planId })).rejects.toMatchObject({ code: 'not_found' });
      await expect(recordPlanUpdate(ctx, { planId, status: 'on_track', note: 'x' }, { expectedVersion: version + 2 })).rejects.toMatchObject({ code: 'not_found' });
      return;
    }
    const view = await plan(ctx, { planId });
    expect(view.access).toBe(access);
    expect(view.actions).toHaveLength(actions);
    expect(view.updates).toHaveLength(updates);
    if (access === 'summary') {
      expect(view.actions[0]).toMatchObject({ mine: true, title: 'Write the handover checklist', can: { complete: true, reschedule: false, drop: false } });
      expect(view.progress).toBeNull();
      expect(JSON.stringify(view)).not.toContain('Brief the supervisors');
      expect(JSON.stringify(view)).not.toContain('Under way');
    }
    const update = recordPlanUpdate(ctx, { planId, status: 'on_track', note: 'Checked' }, { expectedVersion: version + 2 });
    if (manages) await expect(update).resolves.toMatchObject({ state: 'active' });
    else await expect(update).rejects.toMatchObject({ code: 'no_access', details: { rule: 'action-plans.not_managed' } });
  });

  it('an action owner of a draft plan does not reach it yet', async () => {
    const w = await world();
    const draft = await drafted(w);
    await addAction(w.manager.ctx, { planId: draft.planId, title: 'Not yet', ownerPersonId: w.doerPerson, dueOn: DUE }, { expectedVersion: draft.version });
    await expect(plan(w.doer.ctx, { planId: draft.planId })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('a plan of another Organization is not found', async () => {
    const w = await world();
    const { planId } = await active(w);
    const other = await w.t.otherOrganization({ permissions: [MANAGE] });
    await expect(plan(other.ctx, { planId })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('a merge of two Persons', () => {
  it('moves the plans and actions they own to the surviving Person', async () => {
    const w = await world();
    const { planId } = await active(w);
    const repoint = mergeRepoints().find(item => item.module === 'action-plans')!;
    const merge = defineCommand('test.mergeActionPlans189', async (ctx) => {
      await repoint.repoint(ctx, { from: w.doerPerson, to: w.ownerPerson });
      await recordTestAuditEvent(ctx);
    });
    await merge(w.t.ctx, {});
    const view = await plan(w.owner.ctx, { planId });
    expect(view.actions[0]!.owner.personId).toBe(w.ownerPerson);
  });
});
