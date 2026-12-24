/**
 * What the tasks module shows (ADR 0007):
 *
 * - `pendingTasks` / `pendingTaskCount`: the Tasks waiting for the current person that they can do
 *   now (open, in an open Checklist, nothing left to wait for): a source of the Inbox, which merges
 *   them with approval steps and Acceptances.
 * - `checklist`: one Checklist with its Tasks, each with its owners, due day, what it waits for and
 *   whether it is overdue (computed now, in the Checklist's zone).
 * - `taskDetail`: one Task with its evidence: what is required, what the area linked and whether it
 *   is there yet, the Documents the viewer may give, and what the viewer may do.
 *
 * A Checklist and its Tasks are readable by the owners of any of its Tasks and by whoever's
 * population for `huvela.tasks.use` reaches its Person; to anyone else they do not exist. A hidden
 * Checklist (a proposed Journey, an undisclosed case) is in no Inbox, and through this module's own
 * routes it does not exist for anyone; an area's own read that embeds it (`checklist`,
 * `checklistsOf` called inside the area's query, which decided who may see its record) shows it to
 * a viewer whose population reaches its Person, never to its Task owners for being owners.
 */
import { type SQL, and, desc, eq, inArray, isNotNull, lte, or } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../access';
import { documentsOf } from '../documents';
import { HuvelaError } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import { type Id, subjectKinds } from '../ids';
import { type PersonMatch, people } from '../people-port';
import { type Instant, type LocalDate, TimeZone, today } from '../time';
import {
  type Evidence, type EvidenceRequirement, type OwnerRule, type TaskOrigin, type TaskState, type WaiverReasonClass, isOverdue, waitingOn,
} from './domain/checklist';
import { type EvidenceCheck, checkEvidence } from './evidence';
import { type ListRow, type TaskRow, findList, findTask, isOwner, tasksOf } from './checklists';
import { actorUserId, notFound, taskListKind } from './kinds';
import { checklistPage, taskPage } from './notices';
import { type ListState, type OwnedVia, ownedBy, task, taskList, taskTemplateVersion } from './schema';

const CAPABILITY = 'huvela.tasks.use';
const MANAGE = 'huvela.tasks.manage';

type Viewer = { readonly userId: string | null; readonly personId: Id | null };

async function viewer(ctx: OperationContext): Promise<Viewer> {
  return { userId: actorUserId(ctx), personId: await linkedPersonOf(ctx) };
}

async function namesOf(ctx: OperationContext, personIds: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds.filter((id): id is Id => id !== null))];
  if (ids.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
}

/** Whether the viewer's population for `huvela.tasks.use` reaches the Checklist's Person. */
async function inPopulation(ctx: OperationContext, list: ListRow): Promise<boolean> {
  if (!list.personId) return false;
  const found = await readWithAccess(ctx, {
    capability: CAPABILITY,
    subjectKind: taskListKind,
    subject: { person: taskList.personId, relationship: taskList.employmentRelationshipId, legalEntity: taskList.legalEntityId },
    tables: taskList,
    query: ({ where, select }) => ctx.tx.select({ id: taskList.id, ...select }).from(taskList)
      .where(and(eq(taskList.organizationId, ctx.organization.id), eq(taskList.id, list.id), where)),
  });
  return found.length > 0;
}

/**
 * Whether the viewer may see a Checklist: as an owner of one of its Tasks or through their
 * population; a hidden one only through the population, and only inside another module's read.
 */
async function mayRead(ctx: OperationContext, list: ListRow, tasks: readonly TaskRow[], me: Viewer): Promise<boolean> {
  if (list.hidden) return !ctx.operation.startsWith('tasks.') && inPopulation(ctx, list);
  return tasks.some(row => isOwner(row, me)) || inPopulation(ctx, list);
}

/** The Checklist and its Tasks, for a viewer who may see them; `not_found` otherwise. */
async function visibleList(ctx: OperationContext, listId: Id, me: Viewer): Promise<{ list: ListRow; tasks: TaskRow[] }> {
  const list = await findList(ctx, listId);
  if (!list) throw notFound('task_list');
  const tasks = await tasksOf(ctx, list.id);
  if (!(await mayRead(ctx, list, tasks, me))) throw notFound('task_list');
  return { list, tasks };
}

export interface OwnerView {
  readonly personId: Id | null;
  readonly userId: string | null;
  readonly name: string | null;
}

export interface TaskSummary {
  readonly id: Id;
  readonly key: string;
  readonly title: string;
  readonly titleKey: string | null;
  readonly state: TaskState;
  readonly owners: readonly OwnerView[];
  readonly ownerRule: OwnerRule;
  readonly ownedVia: OwnedVia;
  readonly dueOn: LocalDate | null;
  readonly overdue: boolean;
  /** The keys of the Tasks it still waits for. */
  readonly waitingOn: readonly string[];
  readonly requirement: EvidenceRequirement;
  readonly completedAt: Instant | null;
  readonly completedBy: string | null;
  /** The owner without a Host User it was completed for, when it was done on their behalf. */
  readonly onBehalfOf: { readonly personId: Id; readonly name: string | null; readonly note: string | null } | null;
  /** Planned when the Checklist started, or added later with a reason. */
  readonly origin: TaskOrigin;
  readonly addedReason: string | null;
  /** The first due day it had, when a reschedule moved it. */
  readonly originalDueOn: LocalDate | null;
  /** How a waived or cancelled Task was closed. */
  readonly closure: { readonly at: Instant | null; readonly by: string | null; readonly reasonClass: WaiverReasonClass | null; readonly note: string | null } | null;
  /** The viewer is one of its owners. */
  readonly mine: boolean;
  readonly link: string;
  readonly version: number;
}

export interface ChecklistView {
  readonly id: Id;
  readonly templateKey: string;
  readonly templateName: string;
  readonly templateNameKey: string | null;
  readonly templateVersion: number;
  readonly subject: { readonly kind: string; readonly id: Id };
  /** The area that opened it from a resolved definition, and its reference; none for a template's Checklist. */
  readonly origin: { readonly area: string; readonly ref: string } | null;
  /** Shown in no Inbox and sending nothing until it is released. */
  readonly hidden: boolean;
  readonly personId: Id | null;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id | null;
  readonly personName: string | null;
  readonly anchor: LocalDate;
  /** The named anchors, each a LocalDate or an Instant (`anchor` alone for a template's Checklist). */
  readonly anchors: Readonly<Record<string, string>>;
  readonly timeZone: TimeZone;
  readonly state: ListState;
  readonly startedAt: Instant;
  readonly closedAt: Instant | null;
  readonly cancelReason: string | null;
  /** Done of total, where waived and cancelled Tasks do not count. */
  readonly progress: { readonly done: number; readonly total: number; readonly overdue: number };
  readonly tasks: readonly TaskSummary[];
  readonly link: string;
  readonly version: number;
}

async function templateOf(ctx: OperationContext, list: ListRow) {
  if (list.definition || !list.templateVersionId) return { name: list.definition?.name ?? list.templateKey, nameKey: list.definition?.nameKey ?? null, number: 0 };
  const [row] = await ctx.tx.select({ name: taskTemplateVersion.name, nameKey: taskTemplateVersion.nameKey, number: taskTemplateVersion.number })
    .from(taskTemplateVersion)
    .where(and(eq(taskTemplateVersion.organizationId, ctx.organization.id), eq(taskTemplateVersion.id, list.templateVersionId)));
  return row ?? { name: list.templateKey, nameKey: null, number: 0 };
}

function summariesOf(ctx: OperationContext, list: ListRow, rows: readonly TaskRow[], names: ReadonlyMap<Id, string>, me: Viewer): TaskSummary[] {
  const now = ctx.clock.now();
  return rows.map(row => ({
    id: row.id,
    key: row.itemKey,
    title: row.title,
    titleKey: row.titleKey,
    state: row.state,
    owners: row.owners.map(owner => ({ ...owner, name: owner.personId ? names.get(owner.personId) ?? null : null })),
    ownerRule: row.ownerRule,
    ownedVia: row.ownedVia,
    dueOn: row.dueOn,
    overdue: list.state === 'open' && isOverdue(row, now, list.timeZone),
    waitingOn: row.state === 'open' ? waitingOn(row, rows) : [],
    requirement: row.requirement,
    completedAt: row.completedAt,
    completedBy: row.completedByPersonId ? names.get(row.completedByPersonId) ?? null : null,
    onBehalfOf: row.onBehalfOfPersonId ? { personId: row.onBehalfOfPersonId, name: names.get(row.onBehalfOfPersonId) ?? null, note: row.onBehalfNote } : null,
    origin: row.origin,
    addedReason: row.addedReason,
    originalDueOn: row.originalDueOn !== row.dueOn ? row.originalDueOn : null,
    closure: row.state === 'waived' || row.state === 'cancelled'
      ? { at: row.closedAt, by: row.closedByPersonId ? names.get(row.closedByPersonId) ?? null : null, reasonClass: row.waiverReasonClass, note: row.closureNote }
      : null,
    mine: isOwner(row, me),
    link: taskPage(row.id),
    version: row.version,
  }));
}

async function checklistViewOf(ctx: OperationContext, list: ListRow, rows: readonly TaskRow[], me: Viewer): Promise<ChecklistView> {
  const names = await namesOf(ctx, [
    list.personId,
    ...rows.flatMap(row => [...row.owners.map(owner => owner.personId), row.completedByPersonId, row.onBehalfOfPersonId, row.closedByPersonId]),
  ]);
  const template = await templateOf(ctx, list);
  const tasks = summariesOf(ctx, list, rows, names, me);
  return {
    id: list.id,
    templateKey: list.templateKey,
    templateName: template.name,
    templateNameKey: template.nameKey,
    templateVersion: template.number,
    subject: { kind: list.subjectKind, id: list.subjectId },
    origin: list.originArea && list.originRef ? { area: list.originArea, ref: list.originRef } : null,
    hidden: list.hidden,
    personId: list.personId,
    relationshipId: list.employmentRelationshipId,
    legalEntityId: list.legalEntityId,
    personName: list.personId ? names.get(list.personId) ?? null : null,
    anchor: list.anchor,
    anchors: list.anchors,
    timeZone: list.timeZone,
    state: list.state,
    startedAt: list.startedAt,
    closedAt: list.closedAt,
    cancelReason: list.cancelReason,
    progress: {
      done: tasks.filter(item => item.state === 'done').length,
      total: tasks.filter(item => item.state !== 'waived' && item.state !== 'cancelled').length,
      overdue: tasks.filter(item => item.overdue).length,
    },
    tasks,
    link: checklistPage(list.id),
    version: list.version,
  };
}

/** One Checklist with its Tasks; `not_found` for a viewer who may not see it. */
export const checklist = defineQuery('tasks.checklist', async (ctx, input: { listId: Id }): Promise<ChecklistView> => {
  const me = await viewer(ctx);
  const { list, tasks } = await visibleList(ctx, input.listId, me);
  return checklistViewOf(ctx, list, tasks, me);
});

/** The Checklists started for an area's record that the viewer may see, newest first: what an area's page embeds. */
export const checklistsOf = defineQuery('tasks.checklistsOf', async (ctx, input: { subject: { kind: string; id: Id } }): Promise<ChecklistView[]> => {
  const me = await viewer(ctx);
  const lists = await ctx.tx.select().from(taskList)
    .where(and(eq(taskList.organizationId, ctx.organization.id), eq(taskList.subjectKind, subjectKinds.parse(input.subject.kind)), eq(taskList.subjectId, input.subject.id)))
    .orderBy(desc(taskList.startedAt));
  const views: ChecklistView[] = [];
  for (const list of lists) {
    const tasks = await tasksOf(ctx, list.id);
    if (!(await mayRead(ctx, list, tasks, me))) continue;
    views.push(await checklistViewOf(ctx, list, tasks, me));
  }
  return views;
});

/** A Document the viewer may give as the evidence of a Task. */
export interface DocumentChoice {
  readonly documentId: Id;
  readonly title: string | null;
  readonly type: string;
  readonly createdAt: string;
}

export interface TaskView extends TaskSummary {
  readonly description: string | null;
  readonly checklist: ChecklistView;
  /** The reference the area linked as the evidence to wait for, and whether it is there yet. */
  readonly expected: { readonly evidence: Evidence; readonly status: EvidenceCheck } | null;
  /** The evidence it was completed with. */
  readonly evidence: Evidence | null;
  /** For a Document requirement: the issued Documents of the type about the Checklist's Person the viewer may read. */
  readonly documentChoices: readonly DocumentChoice[];
  readonly viewer: { readonly complete: boolean; readonly reassign: boolean };
}

async function documentChoicesFor(ctx: OperationContext, requirement: EvidenceRequirement, personId: Id | null): Promise<DocumentChoice[]> {
  if (requirement.kind !== 'document' || !personId) return [];
  try {
    const documents = await documentsOf(ctx, { personId });
    return documents
      .filter(item => item.type === requirement.documentType && item.current !== null)
      .map(item => ({ documentId: item.id, title: item.title, type: item.type, createdAt: item.createdAt }));
  }
  catch (error) {
    if (HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'no_access')) return [];
    throw error;
  }
}

/** One Task with its evidence and its Checklist; `not_found` for a viewer who may not see it. */
export const taskDetail = defineQuery('tasks.task', async (ctx, input: { taskId: Id }): Promise<TaskView> => {
  const me = await viewer(ctx);
  const found = await findTask(ctx, input.taskId);
  if (!found) throw notFound('task');
  const { list, tasks } = await visibleList(ctx, found.listId, me).catch((error: unknown) => {
    if (HuvelaError.is(error, 'not_found')) throw notFound('task');
    throw error;
  });
  const view = await checklistViewOf(ctx, list, tasks, me);
  const summary = view.tasks.find(item => item.id === found.id)!;
  const open = found.state === 'open' && list.state === 'open';
  let expected: TaskView['expected'] = null;
  if (found.expected) {
    const context = { personId: list.personId, relationshipId: list.employmentRelationshipId, subject: { kind: list.subjectKind, id: list.subjectId }, expected: found.expected };
    const status: EvidenceCheck = open ? await checkEvidence(ctx, found.requirement, found.expected, context) : { ready: true };
    expected = { evidence: found.expected, status };
  }
  const complete = open && !list.hidden && summary.mine && summary.waitingOn.length === 0;
  return {
    ...summary,
    description: found.description,
    checklist: view,
    expected,
    evidence: found.evidence,
    documentChoices: complete && !found.expected ? await documentChoicesFor(ctx, found.requirement, list.personId) : [],
    viewer: { complete, reassign: open && ctx.can(MANAGE) },
  };
});

export interface PendingTaskView {
  readonly personId: Id | null;
  readonly taskId: Id;
  readonly listId: Id;
  readonly title: string;
  readonly titleKey: string | null;
  readonly templateKey: string;
  readonly templateName: string;
  readonly templateNameKey: string | null;
  readonly personName: string | null;
  readonly requirement: EvidenceRequirement['kind'];
  readonly dueOn: LocalDate | null;
  readonly overdue: boolean;
  /** The Task page. */
  readonly link: string;
  /** The Task's version, to send when completing. */
  readonly version: number;
}

/** The Tasks the current person can do now, soonest due first (those without a due day last). */
export const pendingTasks = defineQuery('tasks.pending', async (ctx, _input: Record<string, never>): Promise<PendingTaskView[]> => {
  const me = await viewer(ctx);
  const mine = ownedBy(me);
  if (!mine) return [];
  const rows = await ctx.tx.select({ task, list: taskList, template: { name: taskTemplateVersion.name, nameKey: taskTemplateVersion.nameKey } }).from(task)
    .innerJoin(taskList, and(eq(taskList.organizationId, task.organizationId), eq(taskList.id, task.listId)))
    .leftJoin(taskTemplateVersion, and(eq(taskTemplateVersion.organizationId, taskList.organizationId), eq(taskTemplateVersion.id, taskList.templateVersionId)))
    .where(and(eq(task.organizationId, ctx.organization.id), eq(task.state, 'open'), eq(taskList.state, 'open'), eq(taskList.hidden, false), mine));
  const listIds = [...new Set(rows.map(row => row.list.id))];
  if (listIds.length === 0) return [];
  const siblings = await ctx.tx.select({ listId: task.listId, itemKey: task.itemKey, state: task.state }).from(task)
    .where(and(eq(task.organizationId, ctx.organization.id), inArray(task.listId, listIds)));
  const ready = rows.filter(row => waitingOn(row.task, siblings.filter(item => item.listId === row.list.id)).length === 0);
  const names = await namesOf(ctx, ready.map(row => row.list.personId));
  const now = ctx.clock.now();
  return ready
    .map(({ task: row, list, template }) => ({
      taskId: row.id,
      listId: list.id,
      title: row.title,
      titleKey: row.titleKey,
      templateKey: list.templateKey,
      templateName: template?.name ?? list.definition?.name ?? list.templateKey,
      templateNameKey: template?.nameKey ?? list.definition?.nameKey ?? null,
      personId: list.personId,
      personName: list.personId ? names.get(list.personId) ?? null : null,
      requirement: row.requirement.kind,
      dueOn: row.dueOn,
      overdue: isOverdue(row, now, list.timeZone),
      link: taskPage(row.id),
      version: row.version,
    }))
    .sort((a, b) => (a.dueOn ?? '9999-12-31').localeCompare(b.dueOn ?? '9999-12-31') || a.title.localeCompare(b.title));
});

/** How many Tasks the current person can do now: the Inbox badge's share. */
export const pendingTaskCount = defineQuery('tasks.pendingCount', async (ctx, _input: Record<string, never>): Promise<number> =>
  (await pendingTasks(ctx, {})).length,
);

/** People matching a name, for reassigning a Task (two letters at least). */
export const searchTaskOwners = defineQuery('tasks.people', async (ctx, input: { text: string }): Promise<readonly PersonMatch[]> => {
  const text = input.text.trim();
  if (text.length < 2) return [];
  try {
    return await people(ctx).search(ctx, { text, on: today(ctx.clock, TimeZone.utc), limit: 20 });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return [];
    throw error;
  }
});

/**
 * Whether an open Checklist of a template exists for a subject, without the viewer's access: for an
 * area that opens a Checklist from its own reaction or due work and must not open it twice (the
 * people area's Task for HR when a manager is missing).
 */
export async function openChecklistExists(ctx: OperationContext, input: { templateKey: string; subject: { kind: string; id: Id } }): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: taskList.id }).from(taskList)
    .where(and(
      eq(taskList.organizationId, ctx.organization.id),
      eq(taskList.templateKey, input.templateKey),
      eq(taskList.subjectKind, subjectKinds.parse(input.subject.kind)),
      eq(taskList.subjectId, input.subject.id),
      eq(taskList.state, 'open'),
    ))
    .limit(1);
  return row !== undefined;
}

/** One Task the current person completed, for the Inbox's history. */
export interface CompletedTaskView {
  readonly personId: Id | null;
  readonly taskId: Id;
  readonly listId: Id;
  readonly title: string;
  readonly titleKey: string | null;
  readonly personName: string | null;
  readonly completedAt: Instant;
  /** The Task page. */
  readonly link: string;
}

/**
 * The Tasks the current person completed, newest first: a history source of the Inbox. `before`
 * (inclusive) and `limit` page it: every Task completed at the last instant returned is returned,
 * so a caller paging by instant never loses one.
 */
export const completedTasks = defineQuery('tasks.completed', async (ctx, input: { before?: Instant | null; limit: number }): Promise<CompletedTaskView[]> => {
  const me = await viewer(ctx);
  const own = [
    ...(me.userId ? [eq(task.completedByUserId, me.userId)] : []),
    ...(me.personId ? [eq(task.completedByPersonId, me.personId)] : []),
  ];
  if (own.length === 0) return [];
  const select = (bound: SQL | undefined, limit: number | null) => {
    const query = ctx.tx.select({ task, list: taskList }).from(task)
      .innerJoin(taskList, and(eq(taskList.organizationId, task.organizationId), eq(taskList.id, task.listId)))
      .where(and(eq(task.organizationId, ctx.organization.id), eq(task.state, 'done'), isNotNull(task.completedAt), eq(taskList.hidden, false), or(...own), bound))
      .orderBy(desc(task.completedAt), desc(task.id));
    return limit === null ? query : query.limit(limit);
  };
  const rows = await select(input.before ? lte(task.completedAt, input.before) : undefined, Math.max(1, input.limit));
  const last = rows[rows.length - 1]?.task.completedAt;
  const ties = last && rows.length >= input.limit ? await select(eq(task.completedAt, last), null) : [];
  const byId = new Map([...rows, ...ties].map(row => [row.task.id, row]));
  const names = await namesOf(ctx, [...byId.values()].map(row => row.list.personId));
  return [...byId.values()].flatMap(({ task: row, list }) => (row.completedAt
    ? [{
        taskId: row.id,
        listId: list.id,
        title: row.title,
        titleKey: row.titleKey,
        personId: list.personId,
        personName: list.personId ? names.get(list.personId) ?? null : null,
        completedAt: row.completedAt,
        link: taskPage(row.id),
      }]
    : []));
});
