/**
 * The life-cycle commands of the tasks module (ADR 0080): what an area that authors and resolves
 * its own runs (a Journey) asks of the kernel that executes them. Each is called by the area inside
 * its own command, which has checked the area's own Permission; the kernel checks the rules of
 * Checklists and Tasks.
 *
 * - `openChecklist(ctx, { definition, origin, anchors, subject, participants?, hidden?, on? })`:
 *   a Checklist from a definition the area resolved (stored on it, not published as a template
 *   version), for named anchors (each a LocalDate or an Instant). A due rule names its anchor
 *   (`{ anchor, rule }`) or another item (`{ afterItem, rule }`: due from the day that item is done
 *   or waived). A hidden Checklist shows in no Inbox and sends no notification until
 *   `releaseChecklist`.
 * - `addTasks(ctx, { listId, items, reason })`: ad hoc or reversal Tasks on a running Checklist.
 * - `reschedule(ctx, { listId, anchors, dryRun })`: moves anchors and returns the open Tasks whose
 *   due day moves; a dry run changes nothing (`previewReschedule` is the same dry run as a query,
 *   for a preview). Closed Tasks keep their dates, and every Task keeps the first due day it had.
 * - `bindParticipant(ctx, { listId, role, personId })`: a participant chosen after the start (the
 *   buddy); the open Tasks of the role go to them.
 * - `waiveTask(ctx, { taskId, reasonClass, note })` and `cancelTask(ctx, { taskId, reason })`:
 *   terminal states distinct from done; neither holds back the Tasks waiting on it.
 * - `completeOnBehalf(ctx, { taskId, evidence?, forPersonId, note })`: a user completes the Task of
 *   an owner who has no Host User (a plant worker), recorded as done on their behalf. Called on its
 *   own (a route), it needs `huvela.tasks.manage`.
 * - `releaseChecklist(ctx, { listId })`: a hidden Checklist starts sending its notices.
 *
 * Every command here takes the expected version of the Task or Checklist it changes.
 */
import { linkedPersonOf, linkedUserOf } from '../access';
import { exemptFromAudit, recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import { publish } from '../outbox';
import { people } from '../people-port';
import { Instant, LocalDate, today } from '../time';
import {
  type ChecklistDefinition, type Evidence, type Owner, type TaskItemDefinition, type TaskTemplateDefinition, WAIVER_REASON_CLASSES, type WaiverReasonClass, checkTemplate,
  dueAnchorOf, dueRuleOf, waitingOn,
} from './domain/checklist';
import {
  type ChecklistStatus, type ChecklistSubject, type ListRow, type TaskRow, type TaskStatus, anchorDaysOf, announceReady, auditSubjectOf, calendarFor,
  completeAs, dueOf, earliestOf, entryOf, fallbackOf, findList, insertTasks, lockList, lockTask, planTasks, scheduleOverdue, settleClosed, startChecklist, tasksOf, updateList,
  updateTask,
} from './checklists';
import { taskCancelled, taskWaived } from './events';
import { actorUserId, notFound, refuse, taskKind } from './kinds';
import { notifyAssigned } from './notices';
import { recordEvidenceCheck } from './ports';
import { type Participants, task, taskList } from './schema';
import { TEMPLATE_KEY } from './templates';

const MANAGE = 'huvela.tasks.manage';
const NAME = /^[a-z][a-z0-9_]*$/;
const AREA = /^[a-z][a-z0-9-]*$/;
const LONGEST_REF = 200;

/** A Checklist's anchor: a day, or an instant read on the Checklist's zone. */
export type AnchorValue = LocalDate | Instant;

/** Refuses a definition whose items do not hold together, or that names a record kind nobody registered. */
function checkDefinition(definition: TaskTemplateDefinition, anchors: readonly string[], field: string, offset = 0): void {
  const problem = checkTemplate(definition, { anchors })[0];
  if (problem) {
    const path = problem.path[0] === 'items' && typeof problem.path[1] === 'number' ? ['items', problem.path[1] - offset, ...problem.path.slice(2)] : problem.path;
    throw refuse('invalid_input', `template.${problem.rule}`, [field, ...path].join('.'));
  }
  definition.items.forEach((item, index) => {
    if (index < offset || item.evidence.kind !== 'record') return;
    if (!recordEvidenceCheck(item.evidence.recordKind)) throw refuse('invalid_input', 'record_kind_unregistered', `${field}.items.${index - offset}.evidence.recordKind`);
  });
}

/** The anchors as given, checked: names in snake_case, each a LocalDate or an Instant. */
function checkAnchors(anchors: Readonly<Record<string, AnchorValue>>): Record<string, string> {
  const entries = Object.entries(anchors);
  for (const [name, value] of entries) {
    if (!NAME.test(name)) throw refuse('invalid_input', 'anchor_name', `anchors.${name}`);
    if (!LocalDate.is(value) && !Instant.is(value)) throw refuse('invalid_input', 'anchor_value', `anchors.${name}`);
  }
  return Object.fromEntries(entries);
}

function required(text: string | null | undefined, rule: string, field: string): string {
  const trimmed = text?.trim() ?? '';
  if (!trimmed) throw refuse('invalid_input', rule, field);
  return trimmed;
}

export interface OpenChecklistInput {
  /** The definition the area resolved for this run: its key (`journeys.onboarding`), name and items. */
  readonly definition: ChecklistDefinition;
  /** The area that opens it (its module folder) and its own reference (a Journey's id). */
  readonly origin: { readonly area: string; readonly ref: string };
  /** The named dates the due rules count from (`start_date`, `last_day_worked`); at least one. */
  readonly anchors: Readonly<Record<string, AnchorValue>>;
  readonly subject: ChecklistSubject;
  /** The process participants by role; a role may be bound later (`bindParticipant`). */
  readonly participants?: Participants;
  /** Shows in no Inbox and sends no notification until `releaseChecklist`. */
  readonly hidden?: boolean;
  /** The day owner rules (a line manager, a Unit Head) are read on; the earliest anchor when not given. */
  readonly on?: LocalDate | null;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

/** Opens a Checklist from a definition the area resolved, stored on it (inside the area's command). */
export const openChecklist = defineCommand('tasks.open', async (ctx, input: OpenChecklistInput): Promise<ChecklistStatus> => {
  const definition = input.definition;
  if (!TEMPLATE_KEY.test(definition.key)) throw refuse('invalid_input', 'template_key', 'definition.key');
  const name = required(definition.name, 'template_name_required', 'definition.name');
  if (!AREA.test(input.origin.area)) throw refuse('invalid_input', 'origin', 'origin.area');
  const ref = required(input.origin.ref, 'origin', 'origin.ref');
  if (ref.length > LONGEST_REF) throw refuse('invalid_input', 'origin', 'origin.ref');
  const anchors = checkAnchors(input.anchors);
  if (Object.keys(anchors).length === 0) throw refuse('invalid_input', 'anchors_required', 'anchors');
  checkDefinition(definition, Object.keys(anchors), 'definition');
  return startChecklist(ctx, {
    definition,
    templateVersion: null,
    resolved: { ...definition, name, nameKey: definition.nameKey ?? null },
    origin: { area: input.origin.area, ref },
    anchors,
    subject: input.subject,
    participants: input.participants ?? {},
    hidden: input.hidden ?? false,
    on: input.on ?? null,
    ...(input.id ? { id: input.id } : {}),
    action: 'tasks.task_list.opened',
  });
});

/** The stored Tasks of a Checklist as items, to check new items against. */
const itemsOf = (rows: readonly TaskRow[]): TaskItemDefinition[] => rows.map(row => ({
  key: row.itemKey,
  title: row.title,
  titleKey: row.titleKey,
  owner: row.ownerRule,
  due: row.dueRule,
  evidence: row.requirement,
  dependsOn: row.dependsOn,
}));

function assertOpen(list: ListRow): void {
  if (list.state !== 'open') throw refuse('domain_rule_violated', 'list_not_open');
}

export interface AddTasksInput {
  readonly listId: Id;
  /** New items: keys not used in the Checklist; they may wait for, or be due after, its Tasks. */
  readonly items: readonly TaskItemDefinition[];
  readonly reason: string;
}

/**
 * Adds Tasks to an open Checklist (ad hoc work, reversal Tasks), stored as added with the reason.
 * Their owners are resolved today; the owners of those that wait for nothing are told. Returns
 * the Checklist with the Tasks added.
 */
export const addTasks = defineCommand('tasks.addTasks', async (ctx, input: AddTasksInput): Promise<ChecklistStatus> => {
  const list = await lockList(ctx, input.listId);
  ctx.expectVersion(list.version);
  assertOpen(list);
  const reason = required(input.reason, 'reason_required', 'reason');
  if (input.items.length === 0) throw refuse('invalid_input', 'items_required', 'items');
  const rows = await tasksOf(ctx, list.id);
  const fallback = await fallbackOf(ctx, list);
  checkDefinition({ items: [...itemsOf(rows), ...input.items], fallback }, Object.keys(list.anchors), 'items', rows.length);
  const on = today(ctx.clock, list.timeZone);
  const subject = { relationshipId: list.employmentRelationshipId, legalEntityId: list.legalEntityId };
  const plan = await planTasks(ctx, { items: input.items, fallback }, {
    ...subject,
    participants: list.participants,
    on,
    calendar: await calendarFor(ctx, subject, [list.anchor, on]),
    anchors: anchorDaysOf(list.anchors, list.timeZone),
  });
  const added = await insertTasks(ctx, list.id, plan, {
    firstSequence: Math.max(-1, ...rows.map(row => row.sequence)) + 1,
    firstPosition: Math.max(-1, ...rows.map(row => row.position)) + 1,
    origin: 'added',
    reason,
  });
  const after = await updateList(ctx, list.id, { version: list.version + 1 });
  for (const row of added) await scheduleOverdue(ctx, list, row);
  const all = [...rows, ...added];
  if (!list.hidden) {
    for (const row of added) {
      if (waitingOn(row, all).length === 0) await notifyAssigned(ctx, row.id, row.owners, `task:${row.id}:assigned:0`);
    }
  }
  await recordAuditEvent(ctx, {
    action: 'tasks.task_list.tasks_added',
    subject: auditSubjectOf(list),
    reason,
    changes: added.map(row => ({ table: task, id: row.id, fields: [task.itemKey, task.state, task.origin] })),
  });
  return { listId: list.id, state: after.state, version: after.version, tasks: added.map(entryOf) };
});

/** A Task whose due day a reschedule moves. */
export interface TaskMove {
  readonly taskId: Id;
  readonly key: string;
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
}

export interface RescheduleInput {
  readonly listId: Id;
  /** The anchors that change, by name; the others stay. */
  readonly anchors: Readonly<Record<string, AnchorValue>>;
  /** Only say what would move. */
  readonly dryRun: boolean;
  readonly reason?: string | null;
}

export interface RescheduleResult {
  readonly listId: Id;
  readonly dryRun: boolean;
  /** The open Tasks whose due day moves (or would move). */
  readonly moves: readonly TaskMove[];
  readonly version: number;
}

/** What a reschedule would do: the anchors after it and the open Tasks whose due day moves. */
async function planReschedule(ctx: OperationContext, list: ListRow, given: Readonly<Record<string, AnchorValue>>) {
  assertOpen(list);
  const checked = checkAnchors(given);
  for (const name of Object.keys(checked)) {
    if (!(name in list.anchors)) throw refuse('invalid_input', 'unknown_anchor', `anchors.${name}`);
  }
  const anchors = { ...list.anchors, ...checked };
  const before = anchorDaysOf(list.anchors, list.timeZone);
  const days = anchorDaysOf(anchors, list.timeZone);
  const moved = new Set(Object.keys(days).filter(name => days[name] !== before[name]));
  const first = earliestOf(Object.values(days))!;
  const affected = (await tasksOf(ctx, list.id)).filter((row) => {
    const anchor = row.state === 'open' && row.dueRule ? dueAnchorOf(row.dueRule) : null;
    return anchor !== null && moved.has(anchor);
  });
  const calendar = affected.length > 0
    ? await calendarFor(ctx, { relationshipId: list.employmentRelationshipId, legalEntityId: list.legalEntityId }, [first])
    : null;
  const plans: { row: TaskRow; due: Awaited<ReturnType<typeof dueOf>> }[] = [];
  for (const row of affected) {
    const anchor = days[dueAnchorOf(row.dueRule)!]!;
    const due = await dueOf(ctx, calendar, dueRuleOf(row.dueRule!), anchor);
    if ((due?.dueOn ?? null) !== row.dueOn) plans.push({ row, due });
  }
  const moves = plans.map(({ row, due }): TaskMove => ({ taskId: row.id, key: row.itemKey, from: row.dueOn, to: due?.dueOn ?? null }));
  return { anchors, first, plans, moves, unchanged: JSON.stringify(anchors) === JSON.stringify(list.anchors) };
}

/**
 * Moves anchors of an open Checklist and recomputes the due day of each open Task that counts from
 * one of them, on the Checklist's calendar; done, waived and cancelled Tasks keep their dates, and
 * a Task keeps the first due day it had. A dry run returns the same moves and changes nothing.
 */
export const reschedule = defineCommand('tasks.reschedule', async (ctx, input: RescheduleInput): Promise<RescheduleResult> => {
  const list = await lockList(ctx, input.listId);
  ctx.expectVersion(list.version);
  const plan = await planReschedule(ctx, list, input.anchors);
  if (input.dryRun || plan.unchanged) {
    if (ctx.operation === 'tasks.reschedule') exemptFromAudit(ctx, { reason: input.dryRun ? 'A dry run of a reschedule changes nothing' : 'The anchors given are the anchors in force' });
    return { listId: list.id, dryRun: input.dryRun, moves: plan.moves, version: list.version };
  }
  const after = await updateList(ctx, list.id, { anchors: plan.anchors, anchor: plan.first, version: list.version + 1 });
  for (const { row, due } of plan.plans) {
    const changed = await updateTask(ctx, row.id, { dueOn: due?.dueOn ?? null, dueBasis: due?.basis ?? null, originalDueOn: row.originalDueOn ?? row.dueOn, version: row.version + 1 });
    await scheduleOverdue(ctx, list, changed);
  }
  const reason = input.reason?.trim();
  await recordAuditEvent(ctx, {
    action: 'tasks.task_list.rescheduled',
    subject: auditSubjectOf(list),
    ...(reason ? { reason } : {}),
    changes: [
      { table: taskList, id: list.id, fields: [taskList.anchors, taskList.anchor] },
      ...plan.moves.map(move => ({ table: task, id: move.taskId, fields: [{ column: task.dueOn, from: move.from, to: move.to }] })),
    ],
  });
  return { listId: list.id, dryRun: false, moves: plan.moves, version: after.version };
});

/**
 * The dry run of `reschedule` as a query, for an area's preview of a date change: the open Tasks
 * whose due day would move. The area decides who may see its preview.
 */
export const previewReschedule = defineQuery('tasks.previewReschedule', async (ctx, input: { listId: Id; anchors: Readonly<Record<string, AnchorValue>> }): Promise<RescheduleResult> => {
  const list = await findList(ctx, input.listId);
  if (!list) throw notFound('task_list');
  const plan = await planReschedule(ctx, list, input.anchors);
  return { listId: list.id, dryRun: true, moves: plan.moves, version: list.version };
});

export interface BindParticipantInput {
  readonly listId: Id;
  readonly role: string;
  readonly personId: Id;
}

/**
 * Binds a role of an open Checklist to a Person after it started (the buddy chosen later): the
 * open Tasks owned through that role, by their rule or by the fallback, go to them (a Task a manager
 * of tasks reassigned stays where it is), and they are told of those that wait for nothing.
 */
export const bindParticipant = defineCommand('tasks.bindParticipant', async (ctx, input: BindParticipantInput): Promise<ChecklistStatus> => {
  const list = await lockList(ctx, input.listId);
  ctx.expectVersion(list.version);
  assertOpen(list);
  if (!NAME.test(input.role)) throw refuse('invalid_input', 'participant_role', 'role');
  const names = await people(ctx).displayNames(ctx, { personIds: [input.personId], purpose: 'everyday' });
  if (!names.has(input.personId)) throw refuse('invalid_input', 'unknown_person', 'personId');
  const owners: Owner[] = [{ personId: input.personId, userId: null }];
  const participants: Participants = { ...list.participants, [input.role]: owners };
  const after = await updateList(ctx, list.id, { participants, version: list.version + 1 });
  const fallback = await fallbackOf(ctx, list);
  const ofRole = (rule: TaskRow['ownerRule']) => rule.kind === 'participant' && rule.role === input.role;
  let rows = await tasksOf(ctx, list.id);
  const rebound: TaskRow[] = [];
  for (const row of rows) {
    if (row.state !== 'open' || row.ownedVia === 'reassigned') continue;
    const byRule = ofRole(row.ownerRule);
    if (!byRule && !(row.ownedVia !== 'rule' && ofRole(fallback))) continue;
    if (JSON.stringify(row.owners) === JSON.stringify(owners)) continue;
    rebound.push(await updateTask(ctx, row.id, { owners, ownedVia: byRule ? 'rule' : 'fallback', version: row.version + 1 }));
  }
  rows = rows.map(row => rebound.find(item => item.id === row.id) ?? row);
  if (!list.hidden) {
    for (const row of rebound) {
      if (waitingOn(row, rows).length > 0) continue;
      await notifyAssigned(ctx, row.id, row.owners, `task:${row.id}:assigned:${row.version}`);
    }
  }
  await recordAuditEvent(ctx, {
    action: 'tasks.task_list.participant_bound',
    subject: auditSubjectOf(list),
    changes: [
      { table: taskList, id: list.id, fields: [taskList.participants] },
      ...rebound.map(row => ({ table: task, id: row.id, fields: [task.owners, task.ownedVia] })),
    ],
  });
  return { listId: list.id, state: after.state, version: after.version, tasks: rows.map(entryOf) };
});

/** Locks an open Task of an open Checklist, for a command that closes it. */
async function openTask(ctx: CommandContext, taskId: Id): Promise<{ row: TaskRow; list: ListRow }> {
  const row = await lockTask(ctx, taskId);
  const list = await lockList(ctx, row.listId);
  ctx.expectVersion(row.version);
  if (row.state !== 'open' || list.state !== 'open') throw refuse('domain_rule_violated', 'task_not_open');
  return { row, list };
}

async function closeTask(
  ctx: CommandContext,
  found: { row: TaskRow; list: ListRow },
  closing: { state: 'waived' | 'cancelled'; reasonClass: WaiverReasonClass | null; note: string },
): Promise<TaskStatus> {
  const { row, list } = found;
  const siblings = await tasksOf(ctx, list.id);
  const closed = await updateTask(ctx, row.id, {
    state: closing.state,
    closedAt: ctx.clock.now(),
    closedByUserId: actorUserId(ctx),
    closedByPersonId: await linkedPersonOf(ctx),
    waiverReasonClass: closing.reasonClass,
    closureNote: closing.note,
    version: row.version + 1,
  });
  const data = { listId: list.id, templateKey: list.templateKey, subjectKind: list.subjectKind, subjectId: list.subjectId, taskId: row.id, itemKey: row.itemKey };
  const event = closing.state === 'waived' ? taskWaived : taskCancelled;
  await publish(ctx, event, { subject: { kind: taskKind, id: row.id }, legalEntityId: list.legalEntityId, data });
  const settled = await settleClosed(ctx, list, closed, siblings);
  await recordAuditEvent(ctx, {
    action: closing.state === 'waived' ? 'tasks.task.waived' : 'tasks.task.cancelled',
    subject: auditSubjectOf(list, row.id),
    reason: closing.note,
    changes: [
      { table: task, id: row.id, fields: [{ column: task.state, from: 'open', to: closing.state }, ...(closing.reasonClass ? [task.waiverReasonClass] : [])] },
      ...settled.changes,
    ],
  });
  return { taskId: row.id, listId: list.id, state: closed.state, version: closed.version, listState: settled.listState };
}

export interface WaiveInput {
  readonly taskId: Id;
  readonly reasonClass: WaiverReasonClass;
  readonly note: string;
}

/**
 * Waives an open Task: it will not be done, for a reason class and a note (a Waiver). Never by the
 * Person the Checklist is about. A waived Task is not done, but no longer holds back the Tasks that
 * wait for it.
 */
export const waiveTask = defineCommand('tasks.waive', async (ctx, input: WaiveInput): Promise<TaskStatus> => {
  if (!(WAIVER_REASON_CLASSES as readonly string[]).includes(input.reasonClass)) throw refuse('invalid_input', 'waiver_reason_class', 'reasonClass');
  const note = required(input.note, 'note_required', 'note');
  const found = await openTask(ctx, input.taskId);
  const me = await linkedPersonOf(ctx);
  if (me !== null && me === found.list.personId) throw refuse('no_access', 'own_checklist');
  return closeTask(ctx, found, { state: 'waived', reasonClass: input.reasonClass, note });
});

/** Cancels one open Task that is no longer needed, with a reason; the rest of the Checklist goes on. */
export const cancelTask = defineCommand('tasks.cancelTask', async (ctx, input: { taskId: Id; reason: string }): Promise<TaskStatus> => {
  const reason = required(input.reason, 'reason_required', 'reason');
  return closeTask(ctx, await openTask(ctx, input.taskId), { state: 'cancelled', reasonClass: null, note: reason });
});

export interface CompleteOnBehalfInput {
  readonly taskId: Id;
  /** The evidence; without it, the reference the area linked to the Task. */
  readonly evidence?: Evidence | null;
  /** The owner the Task is done for: a Person among its owners with no Host User. */
  readonly forPersonId: Id;
  /** How it was done for them (a signed printout, a call). */
  readonly note: string;
}

/**
 * Completes a Task for one of its owners who has no Host User, with the evidence it requires: done
 * by the acting user, recorded as on that Person's behalf with the note. Inside an area's command
 * the area has checked its own Permission; called on its own, it needs `huvela.tasks.manage`.
 */
export const completeOnBehalf = defineCommand('tasks.completeOnBehalf', async (ctx, input: CompleteOnBehalfInput): Promise<TaskStatus> => {
  if (ctx.operation === 'tasks.completeOnBehalf' && !ctx.can(MANAGE)) {
    throw new HuvelaError('no_permission', { params: { permission: MANAGE }, message: 'tasks: complete on behalf' });
  }
  const note = required(input.note, 'note_required', 'note');
  const me = { userId: actorUserId(ctx), personId: await linkedPersonOf(ctx) };
  if (me.personId === input.forPersonId) throw refuse('invalid_input', 'on_behalf_of_self', 'forPersonId');
  if (await linkedUserOf(ctx, input.forPersonId)) throw refuse('domain_rule_violated', 'owner_has_login', 'forPersonId');
  return completeAs(ctx, { taskId: input.taskId, evidence: input.evidence ?? null }, me, { personId: input.forPersonId, note });
});

/** Releases a hidden Checklist: its Tasks enter the Inbox, their owners are told and overdue notices are scheduled. */
export const releaseChecklist = defineCommand('tasks.release', async (ctx, input: { listId: Id }): Promise<ChecklistStatus> => {
  const list = await lockList(ctx, input.listId);
  ctx.expectVersion(list.version);
  assertOpen(list);
  if (!list.hidden) throw refuse('domain_rule_violated', 'list_not_hidden');
  const after = await updateList(ctx, list.id, { hidden: false, releasedAt: ctx.clock.now(), version: list.version + 1 });
  const rows = await tasksOf(ctx, list.id);
  for (const row of rows) await scheduleOverdue(ctx, after, row);
  await announceReady(ctx, after, rows);
  await recordAuditEvent(ctx, {
    action: 'tasks.task_list.released',
    subject: auditSubjectOf(list),
    changes: [{ table: taskList, id: list.id, fields: [{ column: taskList.hidden, from: true, to: false }] }],
  });
  return { listId: list.id, state: after.state, version: after.version, tasks: rows.map(entryOf) };
});
