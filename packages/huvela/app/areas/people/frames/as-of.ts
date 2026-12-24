/**
 * The "as of" date of the Person Record: the record read on another day than today, kept in the URL
 * as `?asOf=YYYY-MM-DD`. Pure: no Nuxt, no Vue runtime.
 *
 * Contract of the frame with its tabs: a tab registered with `followsAsOf: true` receives the prop
 * `asOf` (an ISO date, or `null` for today) and reads its effective-dated facts on that day; the
 * frame tells the reader that any other tab is shown as of today. What a tab shows at a past date
 * is what the viewer may see today about that date: the date never widens access.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

const isDate = (value: string): boolean => {
  if (!ISO.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
};

/** The date `?asOf=` asks for, or `null` for today (absent, not a calendar date, or today itself). */
export function readAsOf(value: unknown, today: string): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== 'string' || !isDate(first) || first === today) return null;
  return first;
}

/** The record's query with `asOf` set to `date`, or without it for today; the other keys stay. */
export function withAsOf<V>(query: Readonly<Record<string, V>>, date: string | null, today: string): Record<string, V | string> {
  const rest: Record<string, V | string> = Object.fromEntries(Object.entries(query).filter(([key]) => key !== 'asOf'));
  return date && date !== today && isDate(date) ? { ...rest, asOf: date } : rest;
}

/** Whether a tab reads its facts on the record's date (otherwise the frame says "as of today"). */
export const followsAsOf = (tab: { readonly followsAsOf?: boolean }): boolean => tab.followsAsOf === true;
