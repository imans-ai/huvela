/**
 * The commands on Checklists and Tasks (ADR 0007), and what every command that starts or closes a
 * Task shares:
 *
 * - `instantiateChecklist(ctx, { templateVersionId, anchor, subject, participants? })`: an area,
 *   inside its own command, starts a Checklist from a template version for an anchor date and its
 *   record. Owners, due days and dependencies are fixed now: a later template version changes
 *   nothing here.
 * - `completeTask(ctx, { taskId, evidence? })`: an owner completes a Task with the evidence it
 *   requires, once every Task it waits for is closed (send the Task's version). Without `evidence`,
 *   the reference the area linked is used.
 * - `reassignTask(ctx, { taskId, personId, reason })`: a manager of tasks hands a Task to someone.
 * - `linkEvidence(ctx, { taskId, evidence })`: an area names the record a Task waits for (the
 *   Acceptance or document request it opened, a Questionnaire admission, a record of its own).
 * - `cancelChecklist(ctx, { listId, reason })`: the area's process stopped.
 *
 * The life-cycle commands an area uses on a running Checklist are in `life-cycle.ts`.
 *
 * Hidden: owner resolution (with the fallback), due days on the subject's calendar with the
 * versions used, the overdue notice through the scheduler, the evidence check by the module that
 * owns it, the assignment notices sent as Tasks become ready (never while the Checklist is hidden),
 * the due days counted from an item once it is closed, and the events that let the area move its
 * process on.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../access';
import { type AuditChange, type AuditSubject, recordAuditEvent } from '../audit';
import { type Calendar, type DeadlineRule, calendarOfLegalEntity, calendarOfRelationship, deadline } from '../calendar';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand } from '../http';
import { type Id, subjectKinds } from '../ids';
import { publish } from '../outbox';
import { people } from '../people-port';
import { cancel, schedule } from '../scheduler';
import { Instant, LocalDate, TimeZone, today } from '../time';
import {
  type ChecklistDefinition, type Evidence, type Owner, type OwnerRule, type PlannedTask, TEMPLATE_ANCHOR, type TaskOrigin, type TaskTemplateDefinition, calendarDaysDue,
  dueItemOf, dueRuleOf, evidenceProblem, isClosed, overdueFrom, planChecklist, resolveDue, waitingOn,
} from './domain/checklist';
import { checkEvidence } from './evidence';
import { taskCompleted, taskListCompleted } from './events';
import { actorUserId, notFound, refuse, taskKind, taskListKind } from './kinds';
import { notifyAssigned } from './notices';
import { ownersOf, ruleKey } from './owners';
import { type ListState, type Participants, task, taskList } from './schema';
import { loadTemplateVersion } from './templates';
import { overdueWork } from './work';

const MANAGE = 'huvela.tasks.manage';

export type ListRow = typeof taskList.$inferSelect;
export type TaskRow = typeof task.$inferSelect;

/** The record a Checklist belongs to: the area's subject, with its anchors. */
export interface ChecklistSubject {
  readonly kind: string;
  readonly id: Id;
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
  readonly legalEntityId?: Id | null;
}

export interface InstantiateInput {
  readonly templateVersionId: Id;
  /** The date deadlines count from. */
  readonly anchor: LocalDate;
  readonly subject: ChecklistSubject;
  /** The process participants by role, for `participant` owner rules. */
  readonly participants?: Participants;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

/** One Task as a command leaves it. */
export interface TaskEntry {
  readonly taskId: Id;
  readonly key: string;
  readonly dueOn: LocalDate | null;
  readonly owners: readonly Owner[];
}

/** A Checklist as a command leaves it. */
export interface ChecklistStatus {
  readonly listId: Id;
  readonly state: ListState;
  readonly version: number;
  readonly tasks: readonly TaskEntry[];
}

/** A Task as a command leaves it. */
export interface TaskStatus {
  readonly taskId: Id;
  readonly listId: Id;
  readonly state: TaskRow['state'];
  readonly version: number;
  readonly listState: ListState;
}

export const entryOf = (row: TaskRow): TaskEntry => ({ taskId: row.id, key: row.itemKey, dueOn: row.dueOn, owners: row.owners });

/** The audit subject of a Checklist or one of its Tasks, with the Checklist's anchors. */
export function auditSubjectOf(list: ListRow, taskId?: Id): AuditSubject {
  return {
    kind: taskId ? taskKind : taskListKind,
    id: taskId ?? list.id,
    ...(list.legalEntityId ? { legalEntityId: list.legalEntityId } : {}),
    ...(list.personId ? { personId: list.personId } : {}),
    ...(list.employmentRelationshipId ? { employmentRelationshipId: list.employmentRelationshipId } : {}),
  };
}

export async function findList(ctx: OperationContext, id: Id): Promise<ListRow | null> {
  const [row] = await ctx.tx.select().from(taskList).where(and(eq(taskList.organizationId, ctx.organization.id), eq(taskList.id, id)));
  return row ?? null;
}

export async function findTask(ctx: OperationContext, id: Id): Promise<TaskRow | null> {
  const [row] = await ctx.tx.select().from(task).where(and(eq(task.organizationId, ctx.organization.id), eq(task.id, id)));
  return row ?? null;
}

export async function tasksOf(ctx: OperationContext, listId: Id): Promise<TaskRow[]> {
  return ctx.tx.select().from(task)
    .where(and(eq(task.organizationId, ctx.organization.id), eq(task.listId, listId)))
    .orderBy(task.sequence);
}

export async function lockTask(ctx: CommandContext, id: Id): Promise<TaskRow> {
  const [row] = await ctx.tx.select().from(task).where(and(eq(task.organizationId, ctx.organization.id), eq(task.id, id))).for('update');
  if (!row) throw notFound('task');
  return row;
}

export async function lockList(ctx: CommandContext, id: Id): Promise<ListRow> {
  const [row] = await ctx.tx.select().from(taskList).where(and(eq(taskList.organizationId, ctx.organization.id), eq(taskList.id, id))).for('update');
  if (!row) throw notFound('task_list');
  return row;
}

export async function updateTask(ctx: CommandContext, id: Id, values: Partial<typeof task.$inferInsert>): Promise<TaskRow> {
  const [row] = await ctx.tx.update(task).set(values).where(and(eq(task.organizationId, ctx.organization.id), eq(task.id, id))).returning();
  return row!;
}

export async function updateList(ctx: CommandContext, id: Id, values: Partial<typeof taskList.$inferInsert>): Promise<ListRow> {
  const [row] = await ctx.tx.update(taskList).set(values).where(and(eq(taskList.organizationId, ctx.organization.id), eq(taskList.id, id))).returning();
  return row!;
}

/**
 * The calendar a Checklist's deadlines count on: the relationship's place of work, else its Legal
 * Entity's, read on the first of `days` that has one; `null` when it has neither.
 */
export async function calendarFor(ctx: OperationContext, subject: { relationshipId: Id | null; legalEntityId: Id | null }, days: readonly LocalDate[]): Promise<Calendar | null> {
  for (const on of days) {
    try {
      if (subject.relationshipId) return await calendarOfRelationship(ctx, { relationshipId: subject.relationshipId, date: on });
      if (subject.legalEntityId) return await calendarOfLegalEntity(ctx, { legalEntityId: subject.legalEntityId });
    }
    catch (error) {
      if (!HuvelaError.is(error)) throw error;
    }
  }
  return null;
}

/** A due day and what it was computed with; `null` when the calendar cannot say (a stale dataset, no calendar for business days). */
export async function dueOf(ctx: OperationContext, calendar: Calendar | null, rule: DeadlineRule, anchor: LocalDate): Promise<{ dueOn: LocalDate; basis: TaskRow['dueBasis'] } | null> {
  if (!calendar) {
    const dueOn = calendarDaysDue(rule, anchor);
    return dueOn ? { dueOn, basis: null } : null;
  }
  const result = await deadline(ctx, { calendar, rule, anchor });
  if (result.status !== 'found') return null;
  return { dueOn: result.date, basis: { versions: result.versions, organizationDays: result.organizationDays as Id[] } };
}

/** The day of an anchor: a LocalDate as it is, an Instant on the Checklist's zone. */
export function anchorDay(value: string, zone: TimeZone): LocalDate {
  return LocalDate.is(value) ? value : Instant.inZone(Instant.parse(value), zone).date;
}

/** The days of a Checklist's named anchors on its zone. */
export function anchorDaysOf(anchors: Readonly<Record<string, string>>, zone: TimeZone): Record<string, LocalDate> {
  return Object.fromEntries(Object.entries(anchors).map(([name, value]) => [name, anchorDay(value, zone)]));
}

/** The earliest of some days. */
export const earliestOf = (days: readonly LocalDate[]): LocalDate | null =>
  days.reduce<LocalDate | null>((first, day) => (first === null || LocalDate.compare(day, first) < 0 ? day : first), null);

/** The fallback owner rule of a Checklist: its definition's, or its template version's. */
export async function fallbackOf(ctx: OperationContext, list: ListRow): Promise<OwnerRule> {
  if (list.definition) return list.definition.fallback;
  return (await loadTemplateVersion(ctx, list.templateVersionId!)).definition.fallback;
}

/** What owner rules and due rules are resolved against when Tasks are planned. */
export interface PlanScope {
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id | null;
  readonly participants: Participants;
  /** The day owner rules are read on. */
  readonly on: LocalDate;
  readonly calendar: Calendar | null;
  /** The named anchor days. */
  readonly anchors: Readonly<Record<string, LocalDate>>;
}

/** The Tasks of a definition with their owners and due days, and the calendar basis of each due day. */
export async function planTasks(ctx: OperationContext, definition: TaskTemplateDefinition, scope: PlanScope): Promise<{ planned: PlannedTask[]; basisOf: (item: PlannedTask) => TaskRow['dueBasis'] }> {
  const owners = new Map<string, Owner[]>();
  for (const rule of [definition.fallback, ...definition.items.map(item => item.owner)] as OwnerRule[]) {
    const key = ruleKey(rule);
    if (!owners.has(key)) owners.set(key, await ownersOf(ctx, rule, scope));
  }
  const dueKey = (rule: DeadlineRule, anchor: LocalDate) => JSON.stringify([rule, anchor]);
  const dues = new Map<string, Awaited<ReturnType<typeof dueOf>>>();
  for (const item of definition.items) {
    const resolved = item.due ? resolveDue(item.due, scope.anchors) : null;
    if (!resolved) continue;
    const key = dueKey(resolved.rule, resolved.anchor);
    if (!dues.has(key)) dues.set(key, await dueOf(ctx, scope.calendar, resolved.rule, resolved.anchor));
  }
  const planned = planChecklist(definition, {
    anchor: scope.on,
    anchors: scope.anchors,
    ownersOf: rule => owners.get(ruleKey(rule)) ?? [],
    dueOf: (rule, anchor) => dues.get(dueKey(rule, anchor))?.dueOn ?? null,
  });
  const basisOf = (item: PlannedTask) => {
    const resolved = item.item.due ? resolveDue(item.item.due, scope.anchors) : null;
    return resolved ? dues.get(dueKey(resolved.rule, resolved.anchor))?.basis ?? null : null;
  };
  return { planned, basisOf };
}

/** Inserts planned Tasks into a Checklist, after `sequence` and `position` already used. */
export async function insertTasks(
  ctx: CommandContext,
  listId: Id,
  plan: Awaited<ReturnType<typeof planTasks>>,
  options: { readonly firstSequence: number; readonly firstPosition: number; readonly origin: TaskOrigin; readonly reason: string | null },
): Promise<TaskRow[]> {
  const rows = await ctx.tx.insert(task).values(plan.planned.map((item, index) => ({
    organizationId: ctx.organization.id,
    listId,
    itemKey: item.key,
    position: options.firstPosition + item.position,
    origin: options.origin,
    addedReason: options.reason,
    sequence: options.firstSequence + index,
    title: item.item.title,
    titleKey: item.item.titleKey ?? null,
    description: item.item.description ?? null,
    ownerRule: item.item.owner,
    ownedVia: item.ownedVia,
    owners: item.owners,
    dueRule: item.item.due ?? null,
    dueOn: item.dueOn,
    originalDueOn: item.dueOn,
    dueBasis: plan.basisOf(item),
    requirement: item.item.evidence,
    dependsOn: [...(item.item.dependsOn ?? [])],
    state: 'open' as const,
  }))).returning();
  return [...rows].sort((a, b) => a.sequence - b.sequence);
}

/** The record a Checklist is about, with the Person and Legal Entity of its relationship. */
export async function resolveSubject(ctx: OperationContext, subject: ChecklistSubject): Promise<{ kind: ReturnType<typeof subjectKinds.parse>; id: Id; personId: Id | null; relationshipId: Id | null; legalEntityId: Id | null }> {
  const kind = subjectKinds.parse(subject.kind);
  let { personId = null, legalEntityId = null } = subject;
  const relationshipId = subject.relationshipId ?? null;
  if (relationshipId) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (!facts) throw refuse('invalid_input', 'unknown_relationship', 'subject.relationshipId');
    if ((personId && personId !== facts.personId) || (legalEntityId && legalEntityId !== facts.legalEntityId)) throw refuse('invalid_input', 'subject_mismatch', 'subject');
    personId = facts.personId;
    legalEntityId = facts.legalEntityId;
  }
  return { kind, id: subject.id, personId, relationshipId, legalEntityId };
}

/** Tells the owners of every open Task whose dependencies are closed; a Task already announced is not announced again. Nothing while the Checklist is hidden. */
export async function announceReady(ctx: CommandContext, list: Pick<ListRow, 'hidden'>, rows: readonly TaskRow[]): Promise<void> {
  if (list.hidden) return;
  for (const row of rows) {
    if (row.state !== 'open' || waitingOn(row, rows).length > 0) continue;
    await notifyAssigned(ctx, row.id, row.owners, `task:${row.id}:assigned:${row.ownedVia === 'reassigned' ? row.version : 0}`);
  }
}

/** Schedules (or moves) the overdue notice of an open Task with a due day; nothing while the Checklist is hidden. */
export async function scheduleOverdue(ctx: CommandContext, list: Pick<ListRow, 'hidden' | 'timeZone'>, row: TaskRow): Promise<void> {
  if (list.hidden || row.state !== 'open') return;
  if (!row.dueOn) {
    await cancel(ctx, overdueWork, { key: `task:${row.id}` });
    return;
  }
  await schedule(ctx, overdueWork, { subject: { kind: taskKind, id: row.id }, key: `task:${row.id}`, due: overdueFrom(row.dueOn, list.timeZone), payload: { taskId: row.id } });
}

/** What starting a Checklist needs, from a template version or from a resolved definition. */
export interface StartInput {
  readonly definition: TaskTemplateDefinition;
  readonly templateVersion: { readonly id: Id; readonly key: string } | null;
  readonly resolved: ChecklistDefinition | null;
  readonly origin: { readonly area: string; readonly ref: string } | null;
  /** The named anchors, each a LocalDate or an Instant. */
  readonly anchors: Readonly<Record<string, string>>;
  readonly subject: ChecklistSubject;
  readonly participants: Participants;
  readonly hidden: boolean;
  /** The day owner rules and the calendar are read on; the earliest anchor when not given. */
  readonly on: LocalDate | null;
  readonly id?: Id;
  readonly action: string;
}

/** Starts a Checklist: plans its Tasks, stores them and, unless it is hidden, tells the owners of the Tasks that wait for nothing. */
export async function startChecklist(ctx: CommandContext, input: StartInput): Promise<ChecklistStatus> {
  const subject = await resolveSubject(ctx, input.subject);
  const utcDays = Object.values(anchorDaysOf(input.anchors, TimeZone.utc)).sort();
  const calendar = await calendarFor(ctx, subject, input.on ? [input.on, ...utcDays] : utcDays);
  const zone = calendar?.timeZone ?? TimeZone.utc;
  const anchors = anchorDaysOf(input.anchors, zone);
  const first = earliestOf(Object.values(anchors))!;
  const plan = await planTasks(ctx, input.definition, {
    relationshipId: subject.relationshipId,
    legalEntityId: subject.legalEntityId,
    participants: input.participants,
    on: input.on ?? first,
    calendar,
    anchors,
  });
  const [list] = await ctx.tx.insert(taskList).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    templateVersionId: input.templateVersion?.id ?? null,
    templateKey: input.templateVersion?.key ?? input.resolved!.key,
    definition: input.resolved,
    originArea: input.origin?.area ?? null,
    originRef: input.origin?.ref ?? null,
    subjectKind: subject.kind,
    subjectId: subject.id,
    legalEntityId: subject.legalEntityId,
    personId: subject.personId,
    employmentRelationshipId: subject.relationshipId,
    anchor: first,
    anchors: input.anchors,
    hidden: input.hidden,
    participants: input.participants,
    timeZone: zone,
    state: 'open',
    startedBy: actorUserId(ctx),
    startedAt: ctx.clock.now(),
  }).returning();
  const ordered = await insertTasks(ctx, list!.id, plan, { firstSequence: 0, firstPosition: 0, origin: 'planned', reason: null });
  for (const row of ordered) await scheduleOverdue(ctx, list!, row);
  await announceReady(ctx, list!, ordered);
  await recordAuditEvent(ctx, {
    action: input.action,
    subject: auditSubjectOf(list!),
    changes: [{ table: taskList, id: list!.id, fields: [input.templateVersion ? taskList.templateVersionId : taskList.definition, taskList.anchor, taskList.state] }],
  });
  return { listId: list!.id, state: list!.state, version: list!.version, tasks: ordered.map(entryOf) };
}

/**
 * Starts a Checklist from a template version for an anchor date and an area's record, in the
 * caller's transaction. Each Task gets its owners (the item's rule, else the template's fallback),
 * its due day on the subject's calendar and the evidence it requires; the owners of the Tasks that
 * wait for nothing are told.
 */
export const instantiateChecklist = defineCommand('tasks.instantiate', async (ctx, input: InstantiateInput): Promise<ChecklistStatus> => {
  const version = await loadTemplateVersion(ctx, input.templateVersionId);
  return startChecklist(ctx, {
    definition: version.definition,
    templateVersion: { id: version.id, key: version.templateKey },
    resolved: null,
    origin: null,
    anchors: { [TEMPLATE_ANCHOR]: input.anchor },
    subject: input.subject,
    participants: input.participants ?? {},
    hidden: false,
    on: input.anchor,
    ...(input.id ? { id: input.id } : {}),
    action: 'tasks.task_list.started',
  });
});

/** Whether the actor is one of a Task's owners: by Host User, or by the Person linked to them. */
export function isOwner(row: Pick<TaskRow, 'owners'>, me: { userId: string | null; personId: Id | null }): boolean {
  return row.owners.some(owner => (me.userId !== null && owner.userId === me.userId) || (me.personId !== null && owner.personId === me.personId));
}

/**
 * After a Task closed (done, waived or cancelled): its overdue notice is dropped, the Tasks due
 * after it get their due day (counted from today on the Checklist's calendar, when it was done or
 * waived), and the Checklist is done when every Task is closed; otherwise the owners of the Tasks
 * it unblocked are told. Returns the Checklist's state and the audit changes of what moved.
 */
export async function settleClosed(ctx: CommandContext, list: ListRow, closed: TaskRow, siblings: readonly TaskRow[]): Promise<{ listState: ListState; changes: AuditChange[] }> {
  await cancel(ctx, overdueWork, { key: `task:${closed.id}` });
  let rows = siblings.map(item => (item.id === closed.id ? closed : item));
  const changes: AuditChange[] = [];
  if (closed.state === 'done' || closed.state === 'waived') {
    const followers = rows.filter(row => row.state === 'open' && row.dueRule && dueItemOf(row.dueRule) === closed.itemKey);
    if (followers.length > 0) {
      const calendar = await calendarFor(ctx, { relationshipId: list.employmentRelationshipId, legalEntityId: list.legalEntityId }, [today(ctx.clock, list.timeZone)]);
      const from = today(ctx.clock, list.timeZone);
      for (const follower of followers) {
        const due = await dueOf(ctx, calendar, dueRuleOf(follower.dueRule!), from);
        if (!due) continue;
        const moved = await updateTask(ctx, follower.id, { dueOn: due.dueOn, dueBasis: due.basis, originalDueOn: follower.originalDueOn ?? due.dueOn, version: follower.version + 1 });
        await scheduleOverdue(ctx, list, moved);
        changes.push({ table: task, id: moved.id, fields: [{ column: task.dueOn, from: null, to: due.dueOn }] });
        rows = rows.map(item => (item.id === moved.id ? moved : item));
      }
    }
  }
  if (rows.every(item => isClosed(item.state))) {
    await updateList(ctx, list.id, { state: 'done', closedAt: ctx.clock.now(), version: list.version + 1 });
    const listData = { listId: list.id, templateKey: list.templateKey, subjectKind: list.subjectKind, subjectId: list.subjectId };
    await publish(ctx, taskListCompleted, { subject: { kind: taskListKind, id: list.id }, legalEntityId: list.legalEntityId, data: listData });
    changes.push({ table: taskList, id: list.id, fields: [{ column: taskList.state, from: 'open', to: 'done' }] });
    return { listState: 'done', changes };
  }
  await announceReady(ctx, list, rows);
  return { listState: list.state, changes };
}

export interface CompleteInput {
  readonly taskId: Id;
  /** The evidence; without it, the reference the area linked to the Task. */
  readonly evidence?: Evidence | null;
}

/**
 * Completes a Task (send its version): by one of its owners, once every Task it waits for is
 * closed, with the evidence it requires, checked by the module that owns it. When it is the last,
 * the Checklist is done; otherwise the owners of the Tasks it unblocked are told.
 */
export const completeTask = defineCommand('tasks.complete', async (ctx, input: CompleteInput): Promise<TaskStatus> =>
  completeAs(ctx, input, { userId: actorUserId(ctx), personId: await linkedPersonOf(ctx) }),
);

/** Who completes a Task: the Host User and the Person linked to them. */
export interface Completer {
  readonly userId: string | null;
  readonly personId: Id | null;
}

/** An owner without a Host User a Task is completed for, and the note of the user who completed it. */
export interface OnBehalf {
  readonly personId: Id;
  readonly note: string;
}

/**
 * The completion itself, for `completeTask`, for `completeOnBehalf` (the owner is the Person it is
 * done for) and for the demo seed, which completes as the story's people.
 */
export async function completeAs(ctx: CommandContext, input: CompleteInput, me: Completer, onBehalf: OnBehalf | null = null): Promise<TaskStatus> {
  const row = await lockTask(ctx, input.taskId);
  const list = await lockList(ctx, row.listId);
  if (!isOwner(row, onBehalf ? { userId: null, personId: onBehalf.personId } : me)) throw refuse('no_access', 'not_an_owner');
  ctx.expectVersion(row.version);
  if (row.state !== 'open' || list.state !== 'open') throw refuse('domain_rule_violated', 'task_not_open');
  if (list.hidden) throw refuse('domain_rule_violated', 'list_hidden');
  const siblings = await tasksOf(ctx, list.id);
  const waiting = waitingOn(row, siblings);
  if (waiting.length > 0) throw refuse('domain_rule_violated', 'waiting_on', null, { count: String(waiting.length) });
  const given = input.evidence ?? row.expected ?? null;
  const problem = evidenceProblem(row.requirement, given);
  if (problem) throw refuse('invalid_input', problem, 'evidence');
  if (given) {
    const check = await checkEvidence(ctx, row.requirement, given, {
      personId: list.personId,
      relationshipId: list.employmentRelationshipId,
      subject: { kind: list.subjectKind, id: list.subjectId },
      expected: row.expected,
    });
    if (!check.ready) throw refuse('domain_rule_violated', check.rule, 'evidence');
  }
  const evidence: Evidence | null = given?.kind === 'confirmation'
    ? { kind: 'confirmation', confirmed: true, note: given.note?.trim() || null }
    : given;
  const done = await updateTask(ctx, row.id, {
    state: 'done',
    evidence,
    completedAt: ctx.clock.now(),
    completedByUserId: me.userId,
    completedByPersonId: me.personId,
    ...(onBehalf ? { onBehalfOfPersonId: onBehalf.personId, onBehalfNote: onBehalf.note } : {}),
    version: row.version + 1,
  });
  const listData = { listId: list.id, templateKey: list.templateKey, subjectKind: list.subjectKind, subjectId: list.subjectId };
  await publish(ctx, taskCompleted, { subject: { kind: taskKind, id: row.id }, legalEntityId: list.legalEntityId, data: { ...listData, taskId: row.id, itemKey: row.itemKey } });
  const settled = await settleClosed(ctx, list, done, siblings);
  await recordAuditEvent(ctx, {
    action: onBehalf ? 'tasks.task.completed_on_behalf' : 'tasks.task.completed',
    subject: auditSubjectOf(list, row.id),
    ...(onBehalf ? { reason: onBehalf.note } : {}),
    changes: [
      { table: task, id: row.id, fields: [{ column: task.state, from: 'open', to: 'done' }, task.evidence, ...(onBehalf ? [task.onBehalfOfPersonId] : [])] },
      ...settled.changes,
    ],
  });
  return { taskId: row.id, listId: list.id, state: done.state, version: done.version, listState: settled.listState };
}

export interface ReassignInput {
  readonly taskId: Id;
  readonly personId: Id;
  readonly reason: string;
}

/** Hands an open Task to a named person (a manager of tasks; send the Task's version), who is told. */
export const reassignTask = defineCommand('tasks.reassign', async (ctx, input: ReassignInput): Promise<TaskStatus> => {
  if (!ctx.can(MANAGE)) throw new HuvelaError('no_permission', { params: { permission: MANAGE }, message: 'tasks: reassign' });
  const row = await lockTask(ctx, input.taskId);
  ctx.expectVersion(row.version);
  const list = await lockList(ctx, row.listId);
  if (row.state !== 'open' || list.state !== 'open') throw refuse('domain_rule_violated', 'task_not_open');
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', 'reason');
  const names = await people(ctx).displayNames(ctx, { personIds: [input.personId], purpose: 'everyday' });
  if (!names.has(input.personId)) throw refuse('invalid_input', 'unknown_person', 'personId');
  const after = await updateTask(ctx, row.id, { owners: [{ personId: input.personId, userId: null }], ownedVia: 'reassigned', version: row.version + 1 });
  if (!list.hidden && waitingOn(after, await tasksOf(ctx, list.id)).length === 0) {
    await notifyAssigned(ctx, row.id, after.owners, `task:${row.id}:assigned:${after.version}`);
  }
  await recordAuditEvent(ctx, {
    action: 'tasks.task.reassigned',
    subject: auditSubjectOf(list, row.id),
    reason,
    changes: [{ table: task, id: row.id, fields: [task.owners, task.ownedVia] }],
  });
  return { taskId: row.id, listId: list.id, state: after.state, version: after.version, listState: list.state };
});

/**
 * Names the record a Task waits for (an area, inside its own command): the Acceptance request or
 * document request it opened for the Task, a Questionnaire admission, or a record of a registered
 * kind. Completing the Task then needs nothing more than that record being there.
 */
export const linkEvidence = defineCommand('tasks.linkEvidence', async (ctx, input: { taskId: Id; evidence: Evidence }): Promise<TaskStatus> => {
  const row = await lockTask(ctx, input.taskId);
  const list = await lockList(ctx, row.listId);
  if (row.state !== 'open') throw refuse('domain_rule_violated', 'task_not_open');
  if (input.evidence.kind === 'none' || input.evidence.kind === 'confirmation') throw refuse('invalid_input', 'evidence_reference_required', 'evidence');
  const problem = evidenceProblem(row.requirement, input.evidence);
  if (problem) throw refuse('invalid_input', problem, 'evidence');
  const after = await updateTask(ctx, row.id, { expected: input.evidence, version: row.version + 1 });
  await recordAuditEvent(ctx, {
    action: 'tasks.task.evidence_linked',
    subject: auditSubjectOf(list, row.id),
    changes: [{ table: task, id: row.id, fields: [task.expected] }],
  });
  return { taskId: row.id, listId: list.id, state: after.state, version: after.version, listState: list.state };
});

/** Cancels an open Checklist and its open Tasks, because the area's process stopped (an area, inside its own command). */
export const cancelChecklist = defineCommand('tasks.cancel', async (ctx, input: { listId: Id; reason: string }): Promise<ChecklistStatus> => {
  const list = await lockList(ctx, input.listId);
  if (list.state !== 'open') throw refuse('domain_rule_violated', 'list_not_open');
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', 'reason');
  const rows = await tasksOf(ctx, list.id);
  const now = ctx.clock.now();
  for (const row of rows.filter(item => item.state === 'open')) {
    await updateTask(ctx, row.id, { state: 'cancelled', closedAt: now, closedByUserId: actorUserId(ctx), version: row.version + 1 });
    await cancel(ctx, overdueWork, { key: `task:${row.id}` });
  }
  const after = await updateList(ctx, list.id, { state: 'cancelled', closedAt: now, cancelReason: reason, version: list.version + 1 });
  await recordAuditEvent(ctx, {
    action: 'tasks.task_list.cancelled',
    subject: auditSubjectOf(list),
    reason,
    changes: [{ table: taskList, id: list.id, fields: [{ column: taskList.state, from: 'open', to: 'cancelled' }] }],
  });
  const final = await tasksOf(ctx, list.id);
  return { listId: list.id, state: after.state, version: after.version, tasks: final.map(entryOf) };
});
