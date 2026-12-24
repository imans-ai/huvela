/**
 * How the Inbox orders and pages what the viewer already decided (pure, no I/O): newest decision
 * first, then by the item's id, so the order is total. Paging is keyset: the cursor is the sort key
 * of the last item shown, and the next page is what sorts after it.
 */

/** What the ordering reads of a decided item. */
export interface Decided {
  /** The item's id in the Inbox history, unique across sources. */
  readonly id: string;
  /** When it was decided, completed, accepted or seen, as an ISO instant. */
  readonly decidedAt: string;
}

/** The sort key of a decided item. */
export type HistoryKey = readonly [decidedAt: string, id: string];

export function historyKeyOf(item: Decided): HistoryKey {
  return [item.decidedAt, item.id];
}

/** Newest first, then the greater id first. */
export function compareHistory(a: HistoryKey, b: HistoryKey): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? 1 : -1;
  if (a[1] !== b[1]) return a[1] < b[1] ? 1 : -1;
  return 0;
}

export function encodeHistoryCursor(item: Decided): string {
  return Buffer.from(JSON.stringify(historyKeyOf(item)), 'utf8').toString('base64url');
}

/** The key a cursor carries, or `null` when it is not one this module wrote. */
export function decodeHistoryCursor(cursor: string): HistoryKey | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  }
  catch {
    return null;
  }
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [decidedAt, id] = value as unknown[];
  if (typeof decidedAt !== 'string' || typeof id !== 'string') return null;
  return [decidedAt, id];
}

/** One page of decided items, newest first, after the cursor's item when one is given. */
export function historyPageOf<T extends Decided>(items: readonly T[], options: { readonly after: HistoryKey | null; readonly limit: number }): { readonly items: readonly T[]; readonly next: string | null } {
  const after = options.after;
  const rest = items
    .map(item => ({ item, key: historyKeyOf(item) }))
    .filter(entry => after === null || compareHistory(entry.key, after) > 0)
    .sort((a, b) => compareHistory(a.key, b.key))
    .map(entry => entry.item);
  const shown = rest.slice(0, options.limit);
  const last = shown[shown.length - 1];
  return { items: shown, next: rest.length > shown.length && last ? encodeHistoryCursor(last) : null };
}
