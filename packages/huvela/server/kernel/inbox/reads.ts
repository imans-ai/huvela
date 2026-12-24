/**
 * The Inbox (ADR 0007): one read model over what waits for the current person.
 * Each source is its owner's own "pending for me" read, which already decides who the item is for:
 * the three built owners (an approval step for its approver and, today, their Substitute; a Task
 * for its owners once nothing is left to wait for; an Acceptance for the Person asked) and the
 * sources areas register (`sources.ts`), among them the Inbox's own acknowledgement source.
 *
 * What the Inbox adds:
 *
 * - the access re-check per source: a source is read only when the viewer holds the Host Permission
 *   its owner's acting route asks (`huvela.approvals.decide` to decide, `huvela.tasks.use` to complete
 *   a Task, a registered source's own `permission`); an Acceptance is the person's own and needs
 *   only `huvela.self.use`, like the Inbox;
 * - one shape for every item (kind, source, what it is, who it is about, due state, where it is
 *   acted on);
 * - the order by due state and keyset paging across every source (`domain/order.ts`);
 * - the counts behind the badge and the Home card;
 * - isolation: a source that fails is left out and named in `unavailable`, and the rest is shown.
 *
 * Acting on an item is never done here: each item names the owner's page, an Acceptance carries the
 * request its owner's dialog opens with, and "seen" on an acknowledgement goes to its source
 * (`markSeen`).
 */
import type { PermissionCode } from '@imans/app-kit';
import { type PendingApprovalView, pendingApprovalCount, pendingApprovals } from '../approvals';
import { type AcceptanceRequestView, pendingAcceptanceCount, pendingAcceptances } from '../documents';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import { type LocalDate, TimeZone, today as todayIn } from '../time';
import { type PendingTaskView, pendingTaskCount, pendingTasks } from '../tasks';
import { type DueState, INBOX_KINDS, type InboxKind, type SourceKind, decodeCursor, dueStateOf, pageOf, positionOf } from './domain/order';
import { type Urgency, urgencyOf } from './domain/urgency';
import {
  BUILT_SOURCES, type InboxParams, type InboxParty, type InboxSource, type InboxSourceItem, type InboxSourcePage, readSource, registeredSources,
  sourceOf,
} from './sources';

const DECIDE: PermissionCode = 'huvela.approvals.decide';
const TASKS: PermissionCode = 'huvela.tasks.use';

/** Where an Acceptance is acted on outside the Inbox: For me › Policies and agreements. */
export const ACCEPTANCES_PAGE = '/huvela/me/policies';

/** The Inbox page. */
export const INBOX_PAGE = '/huvela/inbox';

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export const ITEM_ID = /^[\w.:-]{1,200}$/;

/**
 * The day the Inbox reads urgency on. The owners decide what is overdue in their own zones; the
 * groups after it are read on the UTC day, as the approvals module reads its due days.
 */
export function inboxToday(ctx: OperationContext): LocalDate {
  return todayIn(ctx.clock, TimeZone.utc);
}

interface InboxItemBase {
  /** `<kind>:<sourceId>` for the built owners, `<source key>:<sourceId>` for a registered source; stable while the item waits. */
  readonly id: string;
  readonly kind: InboxKind;
  /** The key of the source it came from: the client picks its renderer by it. */
  readonly source: string;
  /** The owner's id of the item: the approval step, the Task, the acceptance request, a source's own id. */
  readonly sourceId: string;
  /** The text to show when the owner wrote one (a Task's title, a Document's title). */
  readonly title: string | null;
  /** The copy key to show instead of `title`, when the owner gives one, filled with `params`. */
  readonly titleKey: string | null;
  readonly params: InboxParams | null;
  /** For an Acceptance without a title: the Document type the screen names it by. */
  readonly documentType: string | null;
  readonly party: InboxParty | null;
  /** The approver the viewer stands in for, as their Substitute today. */
  readonly onBehalfOf: string | null;
  /** When the item started waiting, when its owner says. */
  readonly since: string | null;
  readonly dueOn: LocalDate | null;
  readonly due: DueState;
  /** Its group in the Inbox (overdue, today, this week, later), read on the page's `today`. */
  readonly urgency: Urgency;
  /** Where it is acted on: the decision panel, the Task page, the Acceptances page, the owner's page; an acknowledgement may have none. */
  readonly link: string | null;
  /** The owner's version, to send when acting. */
  readonly version: number;
}

export interface ApprovalDetail {
  readonly caseId: Id;
  readonly requestType: string;
  readonly stageKey: string;
  readonly stageLabel: string | null;
  /** How the viewer is asked: as approver, as fallback holder, by escalation, or with sole authority (which asks for a statement). */
  readonly stepKind: PendingApprovalView['kind'];
}

export interface TaskDetail {
  readonly listId: Id;
  readonly templateName: string;
  readonly templateNameKey: string | null;
  readonly requirement: PendingTaskView['requirement'];
}

interface BuiltItem {
  readonly sourceId: Id;
  readonly link: string;
}

export type InboxItem
  = | (InboxItemBase & BuiltItem & { readonly kind: 'approval'; readonly approval: ApprovalDetail })
    | (InboxItemBase & BuiltItem & { readonly kind: 'task'; readonly task: TaskDetail })
    | (InboxItemBase & BuiltItem & { readonly kind: 'acceptance'; readonly acceptance: AcceptanceRequestView })
    | (InboxItemBase & { readonly kind: SourceKind; readonly detail: Readonly<Record<string, unknown>> | null });

/** How many items wait, in all and by kind; `overdue` counts those past their due day. */
export interface InboxCounts {
  readonly total: number;
  readonly overdue: number;
  readonly approval: number;
  readonly task: number;
  readonly acceptance: number;
  readonly work: number;
  readonly acknowledgement: number;
}

export interface InboxPage {
  readonly items: readonly InboxItem[];
  /** The cursor of the next page, or `null` on the last one. */
  readonly next: string | null;
  /** Counted over every kind, whatever the filter. */
  readonly counts: InboxCounts;
  /** The keys of the sources that failed and are left out of this answer. */
  readonly unavailable: readonly string[];
  /** The day the urgency of each item was read on. */
  readonly today: LocalDate;
}

export interface InboxInput {
  /** Only items of this kind. */
  readonly kind?: InboxKind | null;
  /** The `next` of the page before. */
  readonly after?: string | null;
  readonly limit?: number | null;
}

const NO_EXTRA = { params: null, documentType: null, onBehalfOf: null } as const;

function fromApproval(view: PendingApprovalView, today: LocalDate): InboxItem {
  const due = dueStateOf(view);
  return {
    ...NO_EXTRA,
    id: `approval:${view.stepId}`,
    kind: 'approval',
    source: BUILT_SOURCES.approval,
    sourceId: view.stepId,
    title: null,
    titleKey: view.requestLabelKey,
    party: view.requesterName ? { role: 'requester', name: view.requesterName, ...(view.requesterPersonId ? { personId: view.requesterPersonId } : {}) } : null,
    onBehalfOf: view.onBehalfOf ? view.onBehalfOf.name : null,
    since: view.activatedAt,
    dueOn: view.dueOn,
    due,
    urgency: urgencyOf({ due, dueOn: view.dueOn }, today),
    link: view.link,
    version: view.version,
    approval: { caseId: view.caseId, requestType: view.requestType, stageKey: view.stageKey, stageLabel: view.stageLabel, stepKind: view.kind },
  };
}

function fromTask(view: PendingTaskView, today: LocalDate): InboxItem {
  const due = dueStateOf(view);
  return {
    ...NO_EXTRA,
    id: `task:${view.taskId}`,
    kind: 'task',
    source: BUILT_SOURCES.task,
    sourceId: view.taskId,
    title: view.title,
    titleKey: view.titleKey,
    party: view.personName ? { role: 'subject', name: view.personName, ...(view.personId ? { personId: view.personId } : {}) } : null,
    since: null,
    dueOn: view.dueOn,
    due,
    urgency: urgencyOf({ due, dueOn: view.dueOn }, today),
    link: view.link,
    version: view.version,
    task: { listId: view.listId, templateName: view.templateName, templateNameKey: view.templateNameKey, requirement: view.requirement },
  };
}

function fromAcceptance(view: AcceptanceRequestView): InboxItem {
  return {
    ...NO_EXTRA,
    id: `acceptance:${view.id}`,
    kind: 'acceptance',
    source: BUILT_SOURCES.acceptance,
    sourceId: view.id,
    title: view.title,
    titleKey: null,
    documentType: view.type || null,
    party: null,
    since: view.createdAt,
    dueOn: null,
    due: 'undated',
    urgency: 'later',
    link: ACCEPTANCES_PAGE,
    version: view.version,
    acceptance: view,
  };
}

/** A registered source's item in the Inbox's shape; an item a source got wrong fails the source. */
function fromSource(source: InboxSource, item: InboxSourceItem, today: LocalDate): InboxItem {
  if (!ITEM_ID.test(item.id)) throw new TypeError(`The Inbox source ${source.key} gave an item id that is not [\\w.:-]{1,200}`);
  const link = item.link ?? null;
  if (source.kind === 'work' && !link) throw new TypeError(`The Inbox source ${source.key} gave a work item without a link`);
  if (!item.title && !item.titleKey) throw new TypeError(`The Inbox source ${source.key} gave an item without a title or a title key`);
  const dueOn = item.dueOn ?? null;
  const due = dueStateOf({ dueOn, overdue: item.overdue ?? false });
  return {
    id: `${source.key}:${item.id}`,
    kind: source.kind,
    source: source.key,
    sourceId: item.id,
    title: item.title ?? null,
    titleKey: item.titleKey ?? null,
    params: item.params ?? null,
    documentType: null,
    party: item.party ?? null,
    onBehalfOf: null,
    since: item.since ?? null,
    dueOn,
    due,
    urgency: urgencyOf({ due, dueOn }, today),
    link,
    version: item.version ?? 1,
    detail: item.detail ?? null,
  };
}

/** Whether the viewer may act on a source's items, re-checked on every read. */
export function mayRead(ctx: OperationContext, kind: 'approval' | 'task' | 'acceptance' | InboxSource): boolean {
  if (kind === 'approval') return ctx.can(DECIDE);
  if (kind === 'task') return ctx.can(TASKS);
  if (kind === 'acceptance') return true;
  return kind.permission ? ctx.can(kind.permission) : true;
}

const NO_COUNTS: InboxCounts = { total: 0, overdue: 0, approval: 0, task: 0, acceptance: 0, work: 0, acknowledgement: 0 };

type MutableCounts = { -readonly [K in keyof InboxCounts]: InboxCounts[K] };

interface Gathered {
  readonly items: InboxItem[];
  readonly counts: InboxCounts;
  readonly unavailable: string[];
}

/**
 * What waits for the viewer from every source they may act on, in no order, with the counts of
 * every kind. The built owners are read whole; a registered source is counted, and asked for its
 * items only when they can be shown (`kind`), with the page they are for.
 */
async function gather(ctx: OperationContext, options: { readonly kind: InboxKind | null; readonly page: InboxSourcePage; readonly today: LocalDate }): Promise<Gathered> {
  const today = options.today;
  const items: InboxItem[] = [];
  const unavailable = new Set<string>();
  const counts: MutableCounts = { ...NO_COUNTS };
  const built = [
    { kind: 'approval', read: async () => (await pendingApprovals(ctx, {})).map(view => fromApproval(view, today)) },
    { kind: 'task', read: async () => (await pendingTasks(ctx, {})).map(view => fromTask(view, today)) },
    { kind: 'acceptance', read: async () => (await pendingAcceptances(ctx, {})).map(fromAcceptance) },
  ] as const;
  for (const source of built) {
    if (!mayRead(ctx, source.kind)) continue;
    const read = await readSource(ctx, BUILT_SOURCES[source.kind], source.read);
    if (!read.ok) {
      unavailable.add(BUILT_SOURCES[source.kind]);
      continue;
    }
    counts[source.kind] += read.value.length;
    counts.total += read.value.length;
    counts.overdue += read.value.filter(item => item.due === 'overdue').length;
    items.push(...read.value);
  }
  for (const source of registeredSources()) {
    if (!mayRead(ctx, source)) continue;
    const counted = await readSource(ctx, source.key, () => source.count(ctx));
    if (!counted.ok) {
      unavailable.add(source.key);
      continue;
    }
    counts[source.kind] += counted.value.total;
    counts.total += counted.value.total;
    counts.overdue += counted.value.overdue;
    if (options.kind !== null && options.kind !== source.kind) continue;
    if (counted.value.total === 0) continue;
    const read = await readSource(ctx, source.key, async () => (await source.pending(ctx, options.page)).map(item => fromSource(source, item, today)));
    if (read.ok) items.push(...read.value);
    else unavailable.add(source.key);
  }
  return { items, counts, unavailable: [...unavailable] };
}

function invalidCursor(): HuvelaError {
  return new HuvelaError('invalid_input', {
    i18nKey: 'huvela.inbox.errors.cursor_invalid',
    message: 'inbox: cursor_invalid',
    details: { rule: 'inbox.cursor_invalid', issues: [{ path: ['after'], code: 'cursor_invalid', message: 'huvela.inbox.errors.cursor_invalid' }] },
  });
}

/**
 * What waits for the current person: overdue first, then by due day, then the oldest; one page at a
 * time (send the page's `next` as `after` for the following one), optionally of one kind.
 */
export const inbox = defineQuery('inbox.forCurrentPerson', async (ctx, input: InboxInput): Promise<InboxPage> => {
  const after = input.after ? decodeCursor(input.after) : null;
  if (input.after && after === null) throw invalidCursor();
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const kind = input.kind ?? null;
  const today = inboxToday(ctx);
  const gathered = await gather(ctx, { kind, page: { after: after ? positionOf(after) : null, limit }, today });
  const page = pageOf(kind ? gathered.items.filter(item => item.kind === kind) : gathered.items, { after, limit });
  return { items: page.items, next: page.next, counts: gathered.counts, unavailable: gathered.unavailable, today };
});

/** How many items wait, in all and by kind, for the badge (the built owners' counts do not say what is overdue). */
export type InboxBadge = Omit<InboxCounts, 'overdue'>;

/**
 * How many items wait for the current person: the navigation badge. Asks each source's count, so
 * it never builds the items; a source that fails counts nothing.
 */
export const inboxCount = defineQuery('inbox.count', async (ctx, _input: Record<string, never>): Promise<InboxBadge> => {
  const counts: { -readonly [K in keyof InboxBadge]: number } = { total: 0, approval: 0, task: 0, acceptance: 0, work: 0, acknowledgement: 0 };
  const built = [
    { kind: 'approval', count: () => pendingApprovalCount(ctx, {}) },
    { kind: 'task', count: () => pendingTaskCount(ctx, {}) },
    { kind: 'acceptance', count: () => pendingAcceptanceCount(ctx, {}) },
  ] as const;
  for (const source of built) {
    if (!mayRead(ctx, source.kind)) continue;
    const read = await readSource(ctx, BUILT_SOURCES[source.kind], source.count);
    if (read.ok) counts[source.kind] += read.value;
  }
  for (const source of registeredSources()) {
    if (!mayRead(ctx, source)) continue;
    const read = await readSource(ctx, source.key, () => source.count(ctx));
    if (read.ok) counts[source.kind] += read.value.total;
  }
  counts.total = INBOX_KINDS.reduce((sum, kind) => sum + counts[kind], 0);
  return counts;
});

/** What the Home card shows: the counts and the first few items, in Inbox order. */
export async function homeCardData(ctx: OperationContext, size: number) {
  const gathered = await gather(ctx, { kind: null, page: { after: null, limit: size }, today: inboxToday(ctx) });
  const page = pageOf(gathered.items, { after: null, limit: size });
  return {
    total: gathered.counts.total,
    overdue: gathered.counts.overdue,
    link: INBOX_PAGE,
    items: page.items.map(item => ({
      id: item.id,
      kind: item.kind,
      title: item.title,
      titleKey: item.titleKey,
      params: item.params,
      documentType: item.documentType,
      dueOn: item.dueOn,
      due: item.due,
      link: item.link ?? INBOX_PAGE,
    })),
  };
}

function itemNotFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'inbox_item' }, message: 'inbox: no such item waits for you' });
}

/**
 * The current person says they saw one of their Inbox Acknowledgements (its Inbox `id`): its source
 * records it, and the item leaves their Inbox, and only theirs. Anything else (another kind, another
 * person's item, one already seen, a source the viewer may not read) is not found.
 */
export const markSeen = defineCommand('inbox.markSeen', async (ctx, input: { id: string }): Promise<{ id: string }> => {
  const split = input.id.indexOf(':');
  const source = split > 0 ? sourceOf(input.id.slice(0, split)) : null;
  if (!source || source.kind !== 'acknowledgement' || !source.acknowledge || !mayRead(ctx, source)) throw itemNotFound();
  const recorded = await source.acknowledge(ctx, { id: input.id.slice(split + 1) });
  if (!recorded) throw itemNotFound();
  return { id: input.id };
});
