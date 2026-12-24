/**
 * How urgent an item is, for the Inbox's groups (pure, no I/O):
 *
 * - `overdue`: its owner says the due day has passed (the owner's flag wins, read in its own zone);
 * - `today`: due today (or on a day the reader's today has already passed, when the owner, in its
 *   own zone, does not call it overdue yet);
 * - `this_week`: due in the next six days after today;
 * - `later`: due after that, or with no due day at all.
 *
 * The groups follow the Inbox order, so grouping keeps each item's place in the list.
 */
import type { DueState } from './order';

export const URGENCIES = ['overdue', 'today', 'this_week', 'later'] as const;
export type Urgency = (typeof URGENCIES)[number];

/** How many days after today still count as this week. */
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

/** The urgency of an item with its due state and due day, read on `today` (an ISO local date). */
export function urgencyOf(item: { readonly due: DueState; readonly dueOn: string | null }, today: string): Urgency {
  if (item.due === 'overdue') return 'overdue';
  if (item.dueOn === null) return 'later';
  const days = daysBetween(today, item.dueOn);
  if (days <= 0) return 'today';
  return days <= WEEK_AHEAD_DAYS ? 'this_week' : 'later';
}
