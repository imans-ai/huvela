/**
 * The time axis of a lane timeline: dates to grid columns and back, the column count and the
 * ticks of a scale. Pure: no Vue or Nuxt runtime import.
 *
 * - Dates are calendar dates (`YYYY-MM-DD`), counted in whole days with no time zone.
 * - A range is half-open: `to` is the first day outside it, as an effective-dated period's end.
 * - A column is one day under the `day`, `week` and `month` scales and seven days under `year`,
 *   counted from the range's first day; a column's number is its CSS grid line (1-based).
 * - The scale decides the ticks: every day, every Monday, the first of every month, every 1 January.
 *
 * A later placement layer (drag and keyboard placement) sits on the same functions: `dateOfColumn`
 * is the inverse of `columnOf`, so a pointer position or a keyboard step becomes a date.
 */

export const TIME_SCALES = ['day', 'week', 'month', 'year'] as const;
export type TimeScale = (typeof TIME_SCALES)[number];

/** A half-open range of calendar dates: `to` is the first day outside it. */
export interface DateRange {
  readonly from: string;
  readonly to: string;
}

/** Where an interval sits on the grid: its first line and the line after its last column. */
export interface ColumnSpan {
  readonly start: number;
  readonly end: number;
  /** The interval starts before the range (it is drawn from the first column). */
  readonly clippedStart: boolean;
  /** The interval ends after the range, or has no end. */
  readonly clippedEnd: boolean;
}

export interface Tick {
  readonly date: string;
  readonly column: number;
  readonly label: string;
}

const DAY_MS = 86_400_000;
const COLUMN_DAYS: Readonly<Record<TimeScale, number>> = { day: 1, week: 1, month: 1, year: 7 };
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since 1970-01-01 of a calendar date. */
export function dayNumber(date: string): number {
  const match = DATE.exec(date);
  if (!match) throw new TypeError(`Not a calendar date: ${date}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS;
}

/** The calendar date of a day number. */
export function dateOfDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** A date moved by whole days. */
export const addDays = (date: string, days: number): string => dateOfDay(dayNumber(date) + days);

/** How many columns the range takes under the scale (at least one). */
export function columnCount(scale: TimeScale, range: DateRange): number {
  const days = dayNumber(range.to) - dayNumber(range.from);
  return Math.max(1, Math.ceil(days / COLUMN_DAYS[scale]));
}

/**
 * The grid line where a date's column starts, clamped to the range: `1` for a date on or before the
 * first day, `columnCount + 1` for a date on or after `to`.
 */
export function columnOf(date: string, scale: TimeScale, range: DateRange): number {
  const offset = Math.floor((dayNumber(date) - dayNumber(range.from)) / COLUMN_DAYS[scale]);
  return Math.min(Math.max(offset, 0), columnCount(scale, range)) + 1;
}

/** The first day of a column: the inverse of `columnOf` inside the range. */
export function dateOfColumn(column: number, scale: TimeScale, range: DateRange): string {
  const clamped = Math.min(Math.max(Math.trunc(column), 1), columnCount(scale, range));
  return addDays(range.from, (clamped - 1) * COLUMN_DAYS[scale]);
}

/**
 * Where an interval (`to` exclusive, `null` for no end) sits on the grid, at least one column wide;
 * `null` when it lies entirely outside the range.
 */
export function spanOf(from: string, to: string | null, scale: TimeScale, range: DateRange): ColumnSpan | null {
  const first = dayNumber(range.from);
  const last = dayNumber(range.to);
  const start = dayNumber(from);
  const end = to === null ? null : dayNumber(to);
  if (start >= last || (end !== null && (end <= first || end <= start))) return null;
  const count = columnCount(scale, range);
  const width = COLUMN_DAYS[scale];
  const startLine = Math.max(0, Math.floor((start - first) / width)) + 1;
  const endLine = end === null || end >= last ? count + 1 : Math.ceil((end - first) / width) + 1;
  return {
    start: startLine,
    end: Math.max(endLine, startLine + 1),
    clippedStart: start < first,
    clippedEnd: end === null || end > last,
  };
}

/** The first day of the scale's unit that holds the date (a Monday for `week`). */
function unitStart(date: string, scale: TimeScale): string {
  const [year, month] = date.split('-');
  switch (scale) {
    case 'day':
      return date;
    case 'week': {
      const weekday = (new Date(dayNumber(date) * DAY_MS).getUTCDay() + 6) % 7;
      return addDays(date, -weekday);
    }
    case 'month':
      return `${year}-${month}-01`;
    case 'year':
      return `${year}-01-01`;
  }
}

/** The first day of the next unit of the scale after `start` (a unit's first day). */
function nextUnit(start: string, scale: TimeScale): string {
  const [year, month] = start.split('-').map(Number) as [number, number];
  switch (scale) {
    case 'day':
      return addDays(start, 1);
    case 'week':
      return addDays(start, 7);
    case 'month':
      return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
    case 'year':
      return `${year + 1}-01-01`;
  }
}

/** The range widened to whole units of the scale: from the start of the unit of `from` to the start of the unit after `to`'s last day. */
export function snapRange(range: DateRange, scale: TimeScale): DateRange {
  const lastDay = addDays(range.to, -1);
  const from = unitStart(range.from, scale);
  return { from, to: nextUnit(unitStart(lastDay < from ? from : lastDay, scale), scale) };
}

/** The scale that keeps a range readable: years past two years, months past three months, weeks past three weeks, else days. */
export function fitScale(range: DateRange): TimeScale {
  const days = dayNumber(range.to) - dayNumber(range.from);
  if (days > 730) return 'year';
  if (days > 92) return 'month';
  if (days > 21) return 'week';
  return 'day';
}

const LABELS: Readonly<Record<TimeScale, Intl.DateTimeFormatOptions>> = {
  day: { day: 'numeric' },
  week: { day: 'numeric', month: 'short' },
  month: { month: 'short' },
  year: { year: 'numeric' },
};

/**
 * The ticks of a scale inside the range, each on the line where its unit starts, labelled in the
 * locale: a month tick in January (and the first one) also names its year.
 */
export function ticksFor(scale: TimeScale, range: DateRange, locale: string): Tick[] {
  const ticks: Tick[] = [];
  const end = dayNumber(range.to);
  let date = unitStart(range.from, scale);
  if (dayNumber(date) < dayNumber(range.from)) date = nextUnit(date, scale);
  const format = new Intl.DateTimeFormat(locale, { ...LABELS[scale], timeZone: 'UTC' });
  const withYear = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  while (dayNumber(date) < end) {
    const instant = new Date(dayNumber(date) * DAY_MS);
    const label = scale === 'month' && (ticks.length === 0 || date.endsWith('-01-01')) ? withYear.format(instant) : format.format(instant);
    ticks.push({ date, column: columnOf(date, scale, range), label });
    date = nextUnit(date, scale);
  }
  return ticks;
}
