/**
 * The commands of the `action-plans` kernel module (ADR 0172).
 *
 * - `draftPlan(ctx, { originKind, originRef, title, scope, ownerPersonId, startsOn?, dueOn? })`:
 *   a plan in `draft`, called by the Origin Kind's area inside its own command, which keeps the
 *   finding's fields keyed by the plan's id. The actor holds the Origin Kind's Permission and the
 *   plan is visible to them, or the actor is the owner the plan names.
 * - `activatePlan(ctx, { planId })`: `draft → active`, after the Origin Kind's guard, run in the
 *   same transaction; the Tasks of its actions reach their owners.
 * - `addAction(ctx, { planId, title, ownerPersonId, dueOn })`: an action backed by a Task of the
 *   `tasks` kernel, held back while the plan is a draft.
 * - `rescheduleAction(ctx, { actionId, dueOn, reason? })`, `completeAction(ctx, { actionId })`,
 *   `dropAction(ctx, { actionId, reason })`: an action's life; the first due date is kept.
 * - `recordPlanUpdate(ctx, { planId, status, note })`: a Plan Update on an active plan.
 * - `closePlan(ctx, { planId, outcome, reason? })`: `completed` (every action closed), `not_pursued`
 *   (with the reason, which is shown with the plan) or `cancelled`; open actions are dropped.
 *
 * Who: whoever manages the plan (see `access.ts`); `completeAction` also the action's owner. Every
 * plan command takes the plan's version, every action command the action's. Each one publishes
 * `action-plans.plan.changed.v1` and records its audit event.
 */
import { and, asc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, defineCommand } from '../http';
import { type Id, newId } from '../ids';
import { publish } from '../outbox';
import { people } from '../people-port';
import { timeZoneFor } from '../structure';
import { cancelChecklist, cancelTask, completeTask, openChecklist, releaseChecklist, reschedule } from '../tasks';
import { LocalDate, TimeZone, today } from '../time';
import { type PlanAccess, accessToPlan } from './access';
import { planChanged } from './events';
import { MODULE, actionPlanActionKind, actionPlanKind, actorUserId, notFound, refuse } from './kinds';
import { type OriginKind, type PlanFacts, type PlanScope, originKindOf } from './registry';
import { type PlanOutcome, type UpdateStatus, PLAN_OUTCOMES, UPDATE_STATUSES, actionPlansAction, actionPlansPlan, actionPlansUpdate } from './schema';

export type PlanRow = typeof actionPlansPlan.$inferSelect;
export type ActionRow = typeof actionPlansAction.$inferSelect;

const LONGEST_TITLE = 200;
const LONGEST_TEXT = 2000;
const LONGEST_REF = 200;
/** The anchor of an action's Task: due on the action's own date. */
const DUE_ANCHOR = 'due_on';
const SAME_DAY = { kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after', shift: 'none' } as const;

/** The audit subject of a plan, or of one of its actions. */
export const auditSubject = (plan: PlanRow, actionId?: Id) => ({
  kind: actionId ? actionPlanActionKind : actionPlanKind,
  id: actionId ?? plan.id,
  ...(plan.legalEntityId ? { legalEntityId: plan.legalEntityId } : {}),
});

export function scopeOf(row: Pick<PlanRow, 'scopeKind' | 'legalEntityId' | 'unitId'>): PlanScope {
  if (row.scopeKind === 'legal_entity') return { kind: 'legal_entity', legalEntityId: row.legalEntityId! };
  if (row.scopeKind === 'unit') return { kind: 'unit', unitId: row.unitId!, legalEntityId: row.legalEntityId };
  return { kind: 'organization' };
}

function text(value: string | null | undefined, rule: string, field: string, longest: number): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) throw refuse('invalid_input', rule, field);
  if (trimmed.length > longest) throw refuse('invalid_input', 'too_long', field);
  return trimmed;
}

function optionalText(value: string | null | undefined, field: string): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed.length > LONGEST_TEXT) throw refuse('invalid_input', 'too_long', field);
  return trimmed || null;
}

function date(value: LocalDate | null | undefined, field: string): LocalDate | null {
  if (value === null || value === undefined) return null;
  if (!LocalDate.is(value)) throw refuse('invalid_input', 'date', field);
  return value;
}

function originKind(code: string): OriginKind {
  const kind = originKindOf(code);
  if (!kind) throw refuse('unsupported', 'origin_kind_unregistered', 'originKind', { originKind: code });
  return kind;
}

async function findPlan(ctx: CommandContext, planId: Id): Promise<PlanRow> {
  const [row] = await ctx.tx.select().from(actionPlansPlan)
    .where(and(eq(actionPlansPlan.organizationId, ctx.organization.id), eq(actionPlansPlan.id, planId)))
    .for('update');
  if (!row) throw notFound();
  return row;
}

async function findAction(ctx: CommandContext, actionId: Id): Promise<ActionRow> {
  const [row] = await ctx.tx.select().from(actionPlansAction)
    .where(and(eq(actionPlansAction.organizationId, ctx.organization.id), eq(actionPlansAction.id, actionId)))
    .for('update');
  if (!row) throw notFound('action_plan_action');
  return row;
}

export async function actionsOf(ctx: CommandContext, planId: Id): Promise<ActionRow[]> {
  return ctx.tx.select().from(actionPlansAction)
    .where(and(eq(actionPlansAction.organizationId, ctx.organization.id), eq(actionPlansAction.planId, planId)))
    .orderBy(asc(actionPlansAction.position));
}

/** The plan as the Origin Kind's guard and route read it. */
export function factsOf(row: PlanRow, actions: readonly ActionRow[]): PlanFacts {
  return {
    id: row.id,
    originKind: row.originKind,
    originRef: row.originRef,
    title: row.title,
    scope: scopeOf(row),
    scopeKind: row.scopeKind,
    ownerPersonId: row.ownerPersonId,
    startsOn: row.startsOn,
    dueOn: row.dueOn,
    state: row.state,
    actions: actions.filter(item => item.state !== 'dropped').length,
  };
}

/** Locks a plan for a change: the viewer must manage it (`not_found` when they do not reach it at all). */
async function planToManage(ctx: CommandContext, planId: Id): Promise<PlanRow> {
  const row = await findPlan(ctx, planId);
  const { access } = await accessToPlan(ctx, row.id);
  requireManage(access);
  return row;
}

function requireManage(access: PlanAccess | null): void {
  if (access === null) throw notFound();
  if (access !== 'manage') throw refuse('no_access', 'not_managed');
}

function assertOpen(row: PlanRow): void {
  if (row.state !== 'draft' && row.state !== 'active') throw refuse('domain_rule_violated', 'plan_closed');
}

async function updatePlan(ctx: CommandContext, row: PlanRow, values: Partial<PlanRow>): Promise<PlanRow> {
  const [after] = await ctx.tx.update(actionPlansPlan).set({ ...values, version: row.version + 1 })
    .where(and(eq(actionPlansPlan.organizationId, ctx.organization.id), eq(actionPlansPlan.id, row.id)))
    .returning();
  return after!;
}

async function updateAction(ctx: CommandContext, row: ActionRow, values: Partial<ActionRow>): Promise<ActionRow> {
  const [after] = await ctx.tx.update(actionPlansAction).set({ ...values, version: row.version + 1 })
    .where(and(eq(actionPlansAction.organizationId, ctx.organization.id), eq(actionPlansAction.id, row.id)))
    .returning();
  return after!;
}

export async function announce(ctx: CommandContext, row: PlanRow): Promise<void> {
  await publish(ctx, planChanged, {
    subject: { kind: actionPlanKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { planId: row.id, originKind: row.originKind, originRef: row.originRef, state: row.state },
  });
}

async function checkPerson(ctx: CommandContext, personId: Id, field: string): Promise<void> {
  const names = await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' });
  if (!names.has(personId)) throw refuse('invalid_input', 'unknown_person', field);
}

/** The Legal Entity's time zone, which also proves it exists. */
async function zoneOf(ctx: CommandContext, legalEntityId: Id | null): Promise<TimeZone> {
  if (!legalEntityId) return TimeZone.utc;
  try {
    return (await timeZoneFor(ctx, { legalEntityId, on: today(ctx.clock, TimeZone.utc) })).zone;
  }
  catch (error) {
    if (HuvelaError.is(error) && error.code === 'not_found') throw refuse('invalid_input', 'unknown_legal_entity', 'scope.legalEntityId');
    throw error;
  }
}

function checkScope(scope: PlanScope): { scopeKind: PlanScope['kind']; legalEntityId: Id | null; unitId: Id | null } {
  switch (scope?.kind) {
    case 'organization':
      return { scopeKind: 'organization', legalEntityId: null, unitId: null };
    case 'legal_entity':
      if (!scope.legalEntityId) throw refuse('invalid_input', 'scope', 'scope.legalEntityId');
      return { scopeKind: 'legal_entity', legalEntityId: scope.legalEntityId, unitId: null };
    case 'unit':
      if (!scope.unitId) throw refuse('invalid_input', 'scope', 'scope.unitId');
      return { scopeKind: 'unit', legalEntityId: scope.legalEntityId ?? null, unitId: scope.unitId };
    default:
      throw refuse('invalid_input', 'scope', 'scope.kind');
  }
}

/** The view a command leaves: the plan's id, state and version. */
export interface PlanStatus {
  readonly planId: Id;
  readonly state: PlanRow['state'];
  readonly version: number;
}

/** An action as a command leaves it. */
export interface ActionStatus {
  readonly actionId: Id;
  readonly planId: Id;
  readonly state: ActionRow['state'];
  readonly dueOn: LocalDate;
  readonly taskId: Id;
  readonly version: number;
}

const planStatus = (row: PlanRow): PlanStatus => ({ planId: row.id, state: row.state, version: row.version });
const actionStatus = (row: ActionRow): ActionStatus => ({ actionId: row.id, planId: row.planId, state: row.state, dueOn: row.dueOn, taskId: row.taskId, version: row.version });

export interface DraftPlanInput {
  /** A registered Origin Kind. */
  readonly originKind: string;
  /** The origin's own record (its id), which keeps the finding's fields. */
  readonly originRef: string;
  readonly title: string;
  readonly scope: PlanScope;
  readonly ownerPersonId: Id;
  readonly startsOn?: LocalDate | null;
  readonly dueOn?: LocalDate | null;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

export const draftPlan = defineCommand('action-plans.draftPlan', async (ctx, input: DraftPlanInput): Promise<PlanStatus> => {
  const kind = originKind(input.originKind);
  const originRef = text(input.originRef, 'origin_ref_required', 'originRef', LONGEST_REF);
  const title = text(input.title, 'title_required', 'title', LONGEST_TITLE);
  const scope = checkScope(input.scope);
  const startsOn = date(input.startsOn, 'startsOn');
  const dueOn = date(input.dueOn, 'dueOn');
  if (startsOn && dueOn && LocalDate.compare(dueOn, startsOn) < 0) throw refuse('invalid_input', 'due_before_start', 'dueOn');
  await checkPerson(ctx, input.ownerPersonId, 'ownerPersonId');
  const timeZone = await zoneOf(ctx, scope.legalEntityId);
  const [row] = await ctx.tx.insert(actionPlansPlan).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    originKind: kind.code,
    originRef,
    title,
    ...scope,
    ownerPersonId: input.ownerPersonId,
    startsOn,
    dueOn,
    state: 'draft',
    dataClass: kind.dataClass,
    retention: kind.retention,
    timeZone,
    draftedByUserId: actorUserId(ctx),
  }).returning();
  const { access, me } = await accessToPlan(ctx, row!.id);
  // The owner it names may draft it; anyone else holds the Permission and sees the plan once drafted.
  if (me !== input.ownerPersonId && !(access === 'manage' && ctx.can(kind.managePermission))) {
    throw new HuvelaError('no_permission', { params: { permission: kind.managePermission }, message: 'action-plans: draft a plan' });
  }
  await announce(ctx, row!);
  await recordAuditEvent(ctx, {
    action: 'action-plans.plan.drafted',
    subject: auditSubject(row!),
    changes: [{
      table: actionPlansPlan,
      id: row!.id,
      fields: [actionPlansPlan.originKind, actionPlansPlan.originRef, actionPlansPlan.title, actionPlansPlan.scopeKind, actionPlansPlan.ownerPersonId, { column: actionPlansPlan.state, to: 'draft' }],
    }],
  });
  return planStatus(row!);
});

export const activatePlan = defineCommand('action-plans.activatePlan', async (ctx, input: { planId: Id }): Promise<PlanStatus> => {
  const row = await planToManage(ctx, input.planId);
  ctx.expectVersion(row.version);
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'not_draft');
  const actions = await actionsOf(ctx, row.id);
  const refusal = await originKind(row.originKind).activationGuard(ctx, factsOf(row, actions));
  if (refusal) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: refusal.i18nKey,
      params: { ...(refusal.params ?? {}) },
      message: `action-plans: activation refused by ${row.originKind}`,
      details: { rule: 'action-plans.activation_refused' },
    });
  }
  for (const action of actions.filter(item => item.state === 'open')) await releaseChecklist(ctx, { listId: action.checklistId });
  const after = await updatePlan(ctx, row, { state: 'active', activatedAt: ctx.clock.now() });
  await announce(ctx, after);
  await recordAuditEvent(ctx, {
    action: 'action-plans.plan.activated',
    subject: auditSubject(row),
    changes: [{ table: actionPlansPlan, id: row.id, fields: [{ column: actionPlansPlan.state, from: 'draft', to: 'active' }] }],
  });
  return planStatus(after);
});

export interface AddActionInput {
  readonly planId: Id;
  readonly title: string;
  readonly ownerPersonId: Id;
  readonly dueOn: LocalDate;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

export const addAction = defineCommand('action-plans.addAction', async (ctx, input: AddActionInput): Promise<ActionStatus> => {
  const row = await planToManage(ctx, input.planId);
  ctx.expectVersion(row.version);
  assertOpen(row);
  const title = text(input.title, 'title_required', 'title', LONGEST_TITLE);
  const dueOn = date(input.dueOn, 'dueOn');
  if (!dueOn) throw refuse('invalid_input', 'due_required', 'dueOn');
  if (LocalDate.compare(dueOn, today(ctx.clock, row.timeZone)) < 0) throw refuse('invalid_input', 'due_in_past', 'dueOn');
  await checkPerson(ctx, input.ownerPersonId, 'ownerPersonId');
  const actions = await actionsOf(ctx, row.id);
  const id = input.id ?? newId();
  const checklist = await openChecklist(ctx, {
    definition: {
      key: `${MODULE}.action`,
      name: row.title,
      items: [{ key: 'action', title, owner: { kind: 'person', personId: input.ownerPersonId }, due: { anchor: DUE_ANCHOR, rule: SAME_DAY }, evidence: { kind: 'none' } }],
      fallback: { kind: 'person', personId: row.ownerPersonId },
    },
    origin: { area: MODULE, ref: id },
    anchors: { [DUE_ANCHOR]: dueOn },
    subject: { kind: actionPlanActionKind, id, legalEntityId: row.legalEntityId },
    hidden: row.state === 'draft',
    on: today(ctx.clock, row.timeZone),
  });
  const entry = checklist.tasks[0]!;
  const [action] = await ctx.tx.insert(actionPlansAction).values({
    id,
    organizationId: ctx.organization.id,
    planId: row.id,
    title,
    ownerPersonId: input.ownerPersonId,
    dueOn,
    originalDueOn: dueOn,
    state: 'open',
    position: Math.max(-1, ...actions.map(item => item.position)) + 1,
    checklistId: checklist.listId,
    taskId: entry.taskId,
  }).returning();
  const after = await updatePlan(ctx, row, {});
  await announce(ctx, after);
  await recordAuditEvent(ctx, {
    action: 'action-plans.action.added',
    subject: auditSubject(row, id),
    changes: [{ table: actionPlansAction, id, fields: [actionPlansAction.title, actionPlansAction.ownerPersonId, { column: actionPlansAction.dueOn, to: dueOn }, actionPlansAction.taskId] }],
  });
  return actionStatus(action!);
});

/** Locks an action and its plan for a change by the plan's manager, or, with `owner`, by the action's owner too. */
async function actionToChange(ctx: CommandContext, actionId: Id, options: { owner?: boolean } = {}): Promise<{ action: ActionRow; plan: PlanRow; byOwner: boolean }> {
  const action = await findAction(ctx, actionId);
  const plan = await findPlan(ctx, action.planId);
  const { access, me } = await accessToPlan(ctx, plan.id);
  const byOwner = me !== null && me === action.ownerPersonId;
  if (access === null) throw notFound('action_plan_action');
  if (access !== 'manage' && !(options.owner && byOwner)) throw refuse('no_access', 'not_managed');
  ctx.expectVersion(action.version);
  assertOpen(plan);
  if (action.state !== 'open') throw refuse('domain_rule_violated', 'action_closed');
  return { action, plan, byOwner };
}

/** Whether a refusal says the Task or Checklist was already closed, which the action ignores. */
function alreadyClosed(error: unknown): boolean {
  if (!HuvelaError.is(error, 'domain_rule_violated')) return false;
  const details = error.details as { rule?: unknown } | undefined;
  return details?.rule === 'tasks.task_not_open' || details?.rule === 'tasks.list_not_open';
}

export interface RescheduleActionInput {
  readonly actionId: Id;
  readonly dueOn: LocalDate;
  readonly reason?: string | null;
}

export const rescheduleAction = defineCommand('action-plans.rescheduleAction', async (ctx, input: RescheduleActionInput): Promise<ActionStatus> => {
  const { action, plan } = await actionToChange(ctx, input.actionId);
  const dueOn = date(input.dueOn, 'dueOn');
  if (!dueOn) throw refuse('invalid_input', 'due_required', 'dueOn');
  if (dueOn === action.dueOn) throw refuse('invalid_input', 'due_unchanged', 'dueOn');
  if (LocalDate.compare(dueOn, today(ctx.clock, plan.timeZone)) < 0) throw refuse('invalid_input', 'due_in_past', 'dueOn');
  const reason = optionalText(input.reason, 'reason');
  await reschedule(ctx, { listId: action.checklistId, anchors: { [DUE_ANCHOR]: dueOn }, dryRun: false, ...(reason ? { reason } : {}) });
  const after = await updateAction(ctx, action, { dueOn });
  await announce(ctx, plan);
  await recordAuditEvent(ctx, {
    action: 'action-plans.action.rescheduled',
    subject: auditSubject(plan, action.id),
    ...(reason ? { reason } : {}),
    changes: [{ table: actionPlansAction, id: action.id, fields: [{ column: actionPlansAction.dueOn, from: action.dueOn, to: dueOn }] }],
  });
  return actionStatus(after);
});

export const completeAction = defineCommand('action-plans.completeAction', async (ctx, input: { actionId: Id }): Promise<ActionStatus> => {
  const { action, plan, byOwner } = await actionToChange(ctx, input.actionId, { owner: true });
  if (plan.state !== 'active') throw refuse('domain_rule_violated', 'not_active');
  try {
    if (byOwner) await completeTask(ctx, { taskId: action.taskId, evidence: { kind: 'none' } });
    else await cancelTask(ctx, { taskId: action.taskId, reason: 'The action was completed in its plan' });
  }
  catch (error) {
    if (!alreadyClosed(error)) throw error;
  }
  const after = await updateAction(ctx, action, { state: 'done', closedAt: ctx.clock.now(), closedByUserId: actorUserId(ctx) });
  await announce(ctx, plan);
  await recordAuditEvent(ctx, {
    action: 'action-plans.action.completed',
    subject: auditSubject(plan, action.id),
    changes: [{ table: actionPlansAction, id: action.id, fields: [{ column: actionPlansAction.state, from: 'open', to: 'done' }] }],
  });
  return actionStatus(after);
});

/** Drops an open action: its Checklist is cancelled with the reason. */
async function drop(ctx: CommandContext, action: ActionRow, reason: string): Promise<ActionRow> {
  try {
    await cancelChecklist(ctx, { listId: action.checklistId, reason });
  }
  catch (error) {
    if (!alreadyClosed(error)) throw error;
  }
  return updateAction(ctx, action, { state: 'dropped', dropReason: reason, closedAt: ctx.clock.now(), closedByUserId: actorUserId(ctx) });
}

export const dropAction = defineCommand('action-plans.dropAction', async (ctx, input: { actionId: Id; reason: string }): Promise<ActionStatus> => {
  const { action, plan } = await actionToChange(ctx, input.actionId);
  const reason = text(input.reason, 'reason_required', 'reason', LONGEST_TEXT);
  const after = await drop(ctx, action, reason);
  await announce(ctx, plan);
  await recordAuditEvent(ctx, {
    action: 'action-plans.action.dropped',
    subject: auditSubject(plan, action.id),
    reason,
    changes: [{ table: actionPlansAction, id: action.id, fields: [{ column: actionPlansAction.state, from: 'open', to: 'dropped' }, actionPlansAction.dropReason] }],
  });
  return actionStatus(after);
});

export interface RecordPlanUpdateInput {
  readonly planId: Id;
  readonly status: UpdateStatus;
  readonly note: string;
}

export const recordPlanUpdate = defineCommand('action-plans.recordPlanUpdate', async (ctx, input: RecordPlanUpdateInput): Promise<PlanStatus & { updateId: Id }> => {
  const row = await planToManage(ctx, input.planId);
  ctx.expectVersion(row.version);
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'not_active');
  if (!(UPDATE_STATUSES as readonly string[]).includes(input.status)) throw refuse('invalid_input', 'status', 'status');
  const note = text(input.note, 'note_required', 'note', LONGEST_TEXT);
  const { me } = await accessToPlan(ctx, row.id);
  const [update] = await ctx.tx.insert(actionPlansUpdate).values({
    organizationId: ctx.organization.id,
    planId: row.id,
    status: input.status,
    note,
    recordedAt: ctx.clock.now(),
    recordedByUserId: actorUserId(ctx),
    recordedByPersonId: me,
  }).returning({ id: actionPlansUpdate.id });
  const after = await updatePlan(ctx, row, {});
  await announce(ctx, after);
  await recordAuditEvent(ctx, {
    action: 'action-plans.update.recorded',
    subject: auditSubject(row),
    changes: [{ table: actionPlansUpdate, id: update!.id, fields: [{ column: actionPlansUpdate.status, to: input.status }, actionPlansUpdate.note] }],
  });
  return { ...planStatus(after), updateId: update!.id };
});

export interface ClosePlanInput {
  readonly planId: Id;
  readonly outcome: PlanOutcome;
  /** Required for `not_pursued`, and shown with the plan. */
  readonly reason?: string | null;
}

export const closePlan = defineCommand('action-plans.closePlan', async (ctx, input: ClosePlanInput): Promise<PlanStatus> => {
  const row = await planToManage(ctx, input.planId);
  ctx.expectVersion(row.version);
  if (!(PLAN_OUTCOMES as readonly string[]).includes(input.outcome)) throw refuse('invalid_input', 'outcome', 'outcome');
  assertOpen(row);
  // A draft that never became active may only be cancelled.
  if (row.state === 'draft' && input.outcome !== 'cancelled') throw refuse('domain_rule_violated', 'not_active');
  const reason = input.outcome === 'not_pursued' ? text(input.reason, 'reason_required', 'reason', LONGEST_TEXT) : optionalText(input.reason, 'reason');
  const open = (await actionsOf(ctx, row.id)).filter(item => item.state === 'open');
  if (input.outcome === 'completed' && open.length > 0) throw refuse('domain_rule_violated', 'open_actions', null, { count: String(open.length) });
  const dropped: ActionRow[] = [];
  for (const action of open) dropped.push(await drop(ctx, action, reason ?? 'The plan was closed'));
  const after = await updatePlan(ctx, row, { state: input.outcome, closeReason: reason, closedAt: ctx.clock.now(), closedByUserId: actorUserId(ctx) });
  await announce(ctx, after);
  await recordAuditEvent(ctx, {
    action: `action-plans.plan.${input.outcome}`,
    subject: auditSubject(row),
    ...(reason ? { reason } : {}),
    changes: [
      { table: actionPlansPlan, id: row.id, fields: [{ column: actionPlansPlan.state, from: row.state, to: input.outcome }, actionPlansPlan.closeReason] },
      ...dropped.map(action => ({ table: actionPlansAction, id: action.id, fields: [{ column: actionPlansAction.state, from: 'open', to: 'dropped' }] })),
    ],
  });
  return planStatus(after);
});

/**
 * A Task of an action was completed (the owner did it from their Inbox): the action is done, unless
 * its Origin Kind keeps actions open until they are completed in the plan, in which case it only
 * records when. Runs more than once for one event: the second time changes nothing.
 */
export async function onActionTaskCompleted(ctx: CommandContext, input: { actionId: Id; taskId: Id }): Promise<void> {
  const [action] = await ctx.tx.select().from(actionPlansAction)
    .where(and(eq(actionPlansAction.organizationId, ctx.organization.id), eq(actionPlansAction.id, input.actionId), eq(actionPlansAction.taskId, input.taskId)))
    .for('update');
  if (!action || action.state !== 'open' || action.taskDoneAt) return;
  const plan = await findPlan(ctx, action.planId);
  const kind = originKindOf(plan.originKind);
  const now = ctx.clock.now();
  if (kind?.taskCompletesAction === false || plan.state !== 'active') {
    await updateAction(ctx, action, { taskDoneAt: now });
    await recordAuditEvent(ctx, {
      action: 'action-plans.action.task_done',
      subject: auditSubject(plan, action.id),
      changes: [{ table: actionPlansAction, id: action.id, fields: [actionPlansAction.taskDoneAt] }],
    });
    return;
  }
  await updateAction(ctx, action, { state: 'done', taskDoneAt: now, closedAt: now, closedByUserId: actorUserId(ctx) });
  await announce(ctx, plan);
  await recordAuditEvent(ctx, {
    action: 'action-plans.action.completed',
    subject: auditSubject(plan, action.id),
    changes: [{ table: actionPlansAction, id: action.id, fields: [{ column: actionPlansAction.state, from: 'open', to: 'done' }] }],
  });
}
