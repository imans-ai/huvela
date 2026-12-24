/**
 * How the Inbox orders what waits for the viewer and pages through it (pure, no I/O).
 *
 * - Due state: `overdue` (its owner says the due day has passed), `dated` (a due day still ahead or
 *   today) and `undated`. The owner decides overdue in its own zone; the Inbox never reads a date.
 * - Order: overdue first, then dated, then undated; inside each, the soonest due day first, then the
 *   oldest item, then by kind (approvals, Tasks, Acceptances, an area's work, what asks only to be
 *   seen) and by the item's id, so that every item has one place and the order is total.
 * - Paging is keyset: the cursor is the sort key of the last item shown, and the next page is what
 *   sorts after it. An item decided or completed meanwhile simply drops out; nothing shifts.
 */

/**
 * The kinds of item: the three built owners' (`approval`, `task`, `acceptance`) and the two a
 * registered source gives, `work` (something to do where the item links) and `acknowledgement`
 * (an Inbox Acknowledgement: it asks only to be seen).
 */
export const INBOX_KINDS = ['approval', 'task', 'acceptance', 'work', 'acknowledgement'] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

/** The kinds a registered source may give. */
export const SOURCE_KINDS = ['work', 'acknowledgement'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const DUE_STATES = ['overdue', 'dated', 'undated'] as const;
export type DueState = (typeof DUE_STATES)[number];

/** What the ordering reads of an item. */
export interface Orderable {
  readonly kind: InboxKind;
  /** The item's id in the Inbox, unique across sources. */
  readonly id: string;
  readonly dueOn: string | null;
  readonly due: DueState;
  /** When the item started waiting, as an ISO instant, when its owner says. */
  readonly since: string | null;
}

/** The sort key of an item: compared element by element. */
export type SortKey = readonly [rank: number, due: string, since: string, kind: number, id: string];

const LAST_DAY = '9999-12-31';
const LAST_INSTANT = '9999-12-31T23:59:59.999Z';

/** The due state of an owner's item, from its due day and the owner's own overdue flag. */
export function dueStateOf(item: { readonly dueOn: string | null; readonly overdue: boolean }): DueState {
  if (item.overdue) return 'overdue';
  return item.dueOn === null ? 'undated' : 'dated';
}

export function sortKeyOf(item: Orderable): SortKey {
  return [
    DUE_STATES.indexOf(item.due),
    item.dueOn ?? LAST_DAY,
    item.since ?? LAST_INSTANT,
    INBOX_KINDS.indexOf(item.kind),
    item.id,
  ];
}

function byText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function compareKeys(a: SortKey, b: SortKey): number {
  return a[0] - b[0]
    || byText(a[1], b[1])
    || byText(a[2], b[2])
    || a[3] - b[3]
    || byText(a[4], b[4]);
}

/** The items in Inbox order. */
export function ordered<T extends Orderable>(items: readonly T[]): T[] {
  return items
    .map(item => ({ item, key: sortKeyOf(item) }))
    .sort((a, b) => compareKeys(a.key, b.key))
    .map(({ item }) => item);
}

/** The cursor that continues after `item`. */
export function encodeCursor(item: Orderable): string {
  return Buffer.from(JSON.stringify(sortKeyOf(item)), 'utf8').toString('base64url');
}

/** The sort key a cursor carries, or `null` when it is not one this module wrote. */
export function decodeCursor(cursor: string): SortKey | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  }
  catch {
    return null;
  }
  if (!Array.isArray(value) || value.length !== 5) return null;
  const [rank, due, since, kind, id] = value as unknown[];
  if (typeof rank !== 'number' || typeof kind !== 'number') return null;
  if (typeof due !== 'string' || typeof since !== 'string' || typeof id !== 'string') return null;
  return [rank, due, since, kind, id];
}

/**
 * Where a page starts, as a source reads it: the due state, due day and start of the last item
 * shown. A source that pages by itself may leave out what sorts strictly before it.
 */
export interface Position {
  readonly due: DueState;
  readonly dueOn: string | null;
  readonly since: string | null;
}

/** The position a sort key stands for. */
export function positionOf(key: SortKey): Position {
  return {
    due: DUE_STATES[key[0]] ?? 'undated',
    dueOn: key[1] === LAST_DAY ? null : key[1],
    since: key[2] === LAST_INSTANT ? null : key[2],
  };
}

export interface Page<T> {
  readonly items: readonly T[];
  /** The cursor of the next page, or `null` on the last one. */
  readonly next: string | null;
}

/** One page of the items in Inbox order, after the cursor's item when one is given. */
export function pageOf<T extends Orderable>(items: readonly T[], options: { readonly after: SortKey | null; readonly limit: number }): Page<T> {
  const after = options.after;
  const rest = ordered(items).filter(item => after === null || compareKeys(sortKeyOf(item), after) > 0);
  const shown = rest.slice(0, options.limit);
  const last = shown[shown.length - 1];
  return { items: shown, next: rest.length > shown.length && last ? encodeCursor(last) : null };
}
