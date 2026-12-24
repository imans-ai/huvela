/**
 * The pure rules of the Inbox's split view and its phone twin: the urgency groups, which item the
 * keyboard and the auto-advance move to, the state the URL carries (`?item=`, `?kind=`, `?tab=`)
 * and what a bulk approval reports. Pure: no Nuxt, no Vue runtime.
 */
import { type DueState, INBOX_KINDS, type InboxKind, URGENCIES, type Urgency } from './forms';

/** How many days after today still count as this week (as the server reads it). */
export const WEEK_AHEAD_DAYS = 6;

/** Days since 1970-01-01 of an ISO local date, by the civil calendar (no clock, no `Date`). */
function epochDay(iso: string): number {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** Whole days from `from` to `to`, two ISO local dates. */
function daysBetween(from: string, to: string): number {
  return epochDay(to) - epochDay(from);
}

/**
 * An item's group on `today` (an ISO local date): overdue when its owner says so, today when due
 * today or on a day already passed that its owner does not call overdue yet, this week when due in
 * the next six days, else later (and anything without a due day).
 */
export function urgencyOf(item: { readonly due: DueState; readonly dueOn: string | null }, today: string): Urgency {
  if (item.due === 'overdue') return 'overdue';
  if (item.dueOn === null) return 'later';
  const days = daysBetween(today, item.dueOn);
  if (days <= 0) return 'today';
  return days <= WEEK_AHEAD_DAYS ? 'this_week' : 'later';
}

export interface UrgencyGroup<T> {
  readonly urgency: Urgency;
  readonly items: readonly T[];
}

/** The items in their groups, in group order, each group keeping the items' order; empty groups are left out. */
export function groupByUrgency<T extends { readonly due: DueState; readonly dueOn: string | null }>(items: readonly T[], today: string): UrgencyGroup<T>[] {
  const groups = new Map<Urgency, T[]>(URGENCIES.map(urgency => [urgency, []]));
  for (const item of items) groups.get(urgencyOf(item, today))!.push(item);
  return URGENCIES.flatMap((urgency) => {
    const grouped = groups.get(urgency) ?? [];
    return grouped.length > 0 ? [{ urgency, items: grouped }] : [];
  });
}

/** The movements of the list: `j` the next item, `k` the one before, `advance` where to go once the current item is done. */
export type Movement = 'j' | 'k' | 'advance';

/**
 * The id the list moves to from `current` (an id, or `null` when nothing is chosen yet), in the
 * order the list shows. `j` and `k` stop at the ends; from nothing, `j` takes the first item and `k`
 * the last. `advance` takes the item after `current`, else the one before it, else nothing: after a
 * decision the current item leaves the list, and the next one waits in its place.
 */
export function nextItem(list: readonly { readonly id: string }[], current: string | null, key: Movement): string | null {
  if (list.length === 0) return null;
  const index = current === null ? -1 : list.findIndex(item => item.id === current);
  if (key === 'advance') {
    if (index < 0) return list[0]?.id ?? null;
    return list[index + 1]?.id ?? list[index - 1]?.id ?? null;
  }
  if (index < 0) return (key === 'j' ? list[0] : list[list.length - 1])?.id ?? null;
  const next = Math.min(list.length - 1, Math.max(0, index + (key === 'j' ? 1 : -1)));
  return list[next]?.id ?? null;
}

const ITEM_ID = /^[\w.:-]{1,300}$/;

/** The first value of a query parameter, as Vue Router gives it. */
function firstOf(raw: unknown): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** The item `?item=<kind>:<id>` names, or `null`. */
export function parseItemParam(raw: unknown): string | null {
  const value = firstOf(raw);
  return value !== null && ITEM_ID.test(value) ? value : null;
}

/** The kind `?kind=` names, or `null` for every kind. */
export function parseKindParam(raw: unknown): InboxKind | null {
  const value = firstOf(raw);
  return INBOX_KINDS.find(kind => kind === value) ?? null;
}

export const INBOX_TABS = ['pending', 'history'] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

/** The tab `?tab=` names; Pending unless it says History. */
export function parseTabParam(raw: unknown): InboxTab {
  return firstOf(raw) === 'history' ? 'history' : 'pending';
}

/** What one approval of a bulk run gave. */
export type BulkResult
  = | { readonly id: string; readonly ok: true }
    | { readonly id: string; readonly ok: false; readonly reason: string };

export interface BulkSummary {
  readonly approved: number;
  /** The items refused, each with the owner's reason, which stay selected. */
  readonly refused: readonly { readonly id: string; readonly reason: string }[];
}

export function bulkSummary(results: readonly BulkResult[]): BulkSummary {
  const refused: { id: string; reason: string }[] = [];
  let approved = 0;
  for (const result of results) {
    if (result.ok) approved += 1;
    else refused.push({ id: result.id, reason: result.reason });
  }
  return { approved, refused };
}
