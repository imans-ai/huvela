/**
 * The timeline view of the audit trail and the access log: the rows of the page the table shows,
 * grouped by the day they happened in the viewer's time zone, in the order the server sent them
 * (newest first). Pure: no Nuxt or Vue runtime import.
 */

/** The calendar day (`2026-11-14`) of an instant in `timeZone` (the viewer's when omitted). */
export function dayOf(instant: string, timeZone?: string): string {
  const milliseconds = Date.parse(instant);
  if (Number.isNaN(milliseconds)) throw new RangeError(`Not an instant: ${instant}`);
  const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(timeZone ? { timeZone } : {}) }).formatToParts(milliseconds);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export interface DayGroup<T> {
  /** The local date of the group. */
  readonly day: string;
  readonly items: readonly T[];
}

/** `rows` in groups of one day each, the groups and the rows inside them in the order given. */
export function groupByDay<T>(rows: readonly T[], instantOf: (row: T) => string, timeZone?: string): DayGroup<T>[] {
  const groups: { day: string; items: T[] }[] = [];
  const byDay = new Map<string, { day: string; items: T[] }>();
  for (const row of rows) {
    const day = dayOf(instantOf(row), timeZone);
    let group = byDay.get(day);
    if (!group) {
      group = { day, items: [] };
      byDay.set(day, group);
      groups.push(group);
    }
    group.items.push(row);
  }
  return groups;
}

/** One event as the page words it. */
export interface TimelineEntry {
  readonly id: string;
  /** The instant it happened. */
  readonly at: string;
  readonly icon: string;
  /** What happened, by whom. */
  readonly title: string;
  /** Secondary lines: the subject, the reason. */
  readonly lines: readonly string[];
  /** The accessible name of the button that opens it. */
  readonly openLabel: string;
}
