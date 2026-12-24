/**
 * The year grid of the Settings page "Calendars", pure: a year's twelve months as weeks of seven
 * cells starting on the locale's first weekday, each day with what it is (a working day, a weekly
 * rest day, a public holiday or a day the Organization gives off) and its holidays; the day the
 * keyboard moves to; and the holiday layers the legend turns on and off. No Vue or Nuxt runtime
 * import.
 *
 * Dates are `YYYY-MM-DD` strings on the UTC scale, so a day never shifts with the browser's zone.
 */
import type { Holiday, HolidayScope } from './types';

/** What a day of the grid is. A public holiday wins over a day off, which wins over a rest day. */
export type YearDayKind
  = | 'working'
    | 'rest'
    | 'holiday'
    | 'day_off';

export const YEAR_DAY_KINDS: readonly YearDayKind[] = ['working', 'rest', 'holiday', 'day_off'];

/**
 * How each kind of day is drawn: an icon (none on a working day) and a tint of semantic tokens. The
 * icon and the label carry the meaning; the tint only helps the eye.
 */
export const YEAR_DAY_LOOK: Readonly<Record<YearDayKind, { readonly icon: string | null; readonly tint: string }>> = {
  working: { icon: null, tint: 'bg-default text-default' },
  rest: { icon: 'i-lucide-moon', tint: 'bg-elevated text-muted' },
  holiday: { icon: 'i-lucide-flag', tint: 'bg-primary/10 text-highlighted' },
  day_off: { icon: 'i-lucide-building-2', tint: 'bg-info/10 text-highlighted' },
};

/** The legend's layers, one per scope a holiday comes from; `employer` holds the days the employer observes. */
export const CALENDAR_LAYERS: readonly HolidayScope[] = ['national', 'subdivision', 'municipal', 'employer'];

/** The cell of `date` in a grid; `null` outside its year. */
export function cellOf(grid: YearGrid, date: string): YearCell | null {
  const month = grid.months[monthOf(date) - 1];
  if (!month || !date.startsWith(`${grid.year}-`)) return null;
  for (const week of month.weeks) {
    const cell = week.cells.find(found => found?.date === date);
    if (cell) return cell;
  }
  return null;
}

/** What the grid is drawn from: the weekly rest days (ISO, 1 Monday … 7 Sunday) and the holidays shown. */
export interface YearDays {
  readonly restDays: readonly number[];
  readonly holidays: readonly Holiday[];
}

export interface YearCell {
  readonly date: string;
  readonly day: number;
  /** ISO weekday, 1 Monday … 7 Sunday. */
  readonly weekday: number;
  readonly kind: YearDayKind;
  /** The holidays and days off on this date, public ones first. */
  readonly holidays: readonly Holiday[];
}

/** What a day already is, as the day form shows it before its fields. */
export interface GridDayFacts {
  readonly kind: YearDayKind;
  readonly holidays: readonly Holiday[];
  /** The legal source of the weekly rest days. */
  readonly restSource: string | null;
}

/** Seven slots from the first weekday; `null` where the day belongs to another month. */
export interface YearWeek {
  readonly key: string;
  readonly cells: readonly (YearCell | null)[];
}

export interface YearMonth {
  /** 1 January … 12 December. */
  readonly month: number;
  /** `YYYY-MM`. */
  readonly key: string;
  readonly weeks: readonly YearWeek[];
}

export interface YearGrid {
  readonly year: number;
  readonly firstWeekday: number;
  /** The weekdays of a week in the order the grid shows them. */
  readonly weekdays: readonly number[];
  readonly months: readonly YearMonth[];
}

/** Regions whose week starts on Sunday, for runtimes that cannot tell (CLDR week data). */
const SUNDAY_FIRST = new Set(['AG', 'AS', 'BR', 'BS', 'BT', 'BW', 'BZ', 'CA', 'CO', 'DM', 'DO', 'ET', 'GT', 'GU', 'HK', 'HN', 'ID', 'IL', 'IN', 'JM', 'JP', 'KE', 'KH', 'KR', 'LA', 'MH', 'MM', 'MO', 'MT', 'MX', 'MZ', 'NI', 'NP', 'PA', 'PE', 'PH', 'PK', 'PR', 'PT', 'PY', 'SA', 'SG', 'SV', 'TH', 'TT', 'TW', 'UM', 'US', 'VE', 'VI', 'WS', 'YE', 'ZA', 'ZW']);

interface WeekInfo {
  readonly firstDay: number;
}

interface LocaleWithWeek {
  readonly region?: string;
  getWeekInfo?: () => WeekInfo;
  readonly weekInfo?: WeekInfo;
  maximize: () => { readonly region?: string };
}

/**
 * The first day of the week in a locale (ISO: 1 Monday … 7 Sunday), from the runtime's week data
 * where it has it, else from the region (the fallback list only answers runtimes without data).
 */
export function firstWeekday(locale: string): number {
  let tag: LocaleWithWeek;
  try {
    tag = new Intl.Locale(locale) as unknown as LocaleWithWeek;
  }
  catch {
    return 1;
  }
  const info = typeof tag.getWeekInfo === 'function' ? tag.getWeekInfo() : tag.weekInfo;
  if (info && Number.isInteger(info.firstDay) && info.firstDay >= 1 && info.firstDay <= 7) return info.firstDay;
  const region = tag.region ?? tag.maximize().region;
  return region && SUNDAY_FIRST.has(region) ? 7 : 1;
}

function utc(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isoWeekday(date: Date): number {
  const weekday = date.getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function addDays(date: string, days: number): string {
  const value = utc(date);
  value.setUTCDate(value.getUTCDate() + days);
  return iso(value);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad = (value: number) => String(value).padStart(2, '0');

/** How many slots a weekday sits after the first weekday. */
const offsetOf = (weekday: number, first: number) => (weekday - first + 7) % 7;

function kindOf(weekday: number, holidays: readonly Holiday[], restDays: ReadonlySet<number>): YearDayKind {
  if (holidays.some(holiday => holiday.scope !== 'employer')) return 'holiday';
  if (holidays.length > 0) return 'day_off';
  return restDays.has(weekday) ? 'rest' : 'working';
}

/** The twelve months of `year` as weeks and cells, the week starting on `locale`'s first weekday. */
export function yearGrid(year: number, locale: string, days: YearDays): YearGrid {
  const first = firstWeekday(locale);
  const restDays = new Set(days.restDays);
  const byDate = new Map<string, Holiday[]>();
  for (const holiday of days.holidays) {
    if (!holiday.date.startsWith(`${year}-`)) continue;
    const list = byDate.get(holiday.date) ?? [];
    list.push(holiday);
    byDate.set(holiday.date, list);
  }
  const months = Array.from({ length: 12 }, (_, index): YearMonth => {
    const month = index + 1;
    const key = `${year}-${pad(month)}`;
    const length = daysInMonth(year, month);
    const lead = offsetOf(isoWeekday(utc(`${key}-01`)), first);
    const slots: (YearCell | null)[] = Array.from({ length: lead }, () => null);
    for (let day = 1; day <= length; day += 1) {
      const date = `${key}-${pad(day)}`;
      const weekday = isoWeekday(utc(date));
      const holidays = [...(byDate.get(date) ?? [])].sort((a, b) => Number(a.scope === 'employer') - Number(b.scope === 'employer'));
      slots.push({ date, day, weekday, kind: kindOf(weekday, holidays, restDays), holidays });
    }
    while (slots.length % 7 !== 0) slots.push(null);
    const weeks = Array.from({ length: slots.length / 7 }, (_, week): YearWeek => ({
      key: `${key}:${week}`,
      cells: slots.slice(week * 7, week * 7 + 7),
    }));
    return { month, key, weeks };
  });
  const weekdays = Array.from({ length: 7 }, (_, index) => ((first - 1 + index) % 7) + 1);
  return { year, firstWeekday: first, weekdays, months };
}

/** Where the grid stands: its year and the first weekday its weeks start on. */
export interface GridPosition {
  readonly year: number;
  readonly firstWeekday: number;
}

/**
 * The day a key moves to from `date`: the side arrows a day, up and down a week, Home and End the
 * ends of the week inside the month, Page Up and Page Down a month (kept to the month's last day).
 * `null` when the key does not move, or the day would leave the year.
 */
export function moveDay(date: string, key: string, at: GridPosition): string | null {
  const [, monthText] = date.split('-');
  const month = Number(monthText);
  const day = Number(date.slice(8, 10));
  let next: string | null = null;
  switch (key) {
    case 'ArrowRight':
      next = addDays(date, 1);
      break;
    case 'ArrowLeft':
      next = addDays(date, -1);
      break;
    case 'ArrowDown':
      next = addDays(date, 7);
      break;
    case 'ArrowUp':
      next = addDays(date, -7);
      break;
    case 'Home':
    case 'End': {
      const offset = offsetOf(isoWeekday(utc(date)), at.firstWeekday);
      const target = key === 'Home' ? addDays(date, -offset) : addDays(date, 6 - offset);
      const start = `${at.year}-${pad(month)}-01`;
      const end = `${at.year}-${pad(month)}-${pad(daysInMonth(at.year, month))}`;
      next = target;
      if (target < start) next = start;
      if (target > end) next = end;
      break;
    }
    case 'PageDown':
    case 'PageUp': {
      const to = month + (key === 'PageDown' ? 1 : -1);
      if (to < 1 || to > 12) return null;
      next = `${at.year}-${pad(to)}-${pad(Math.min(day, daysInMonth(at.year, to)))}`;
      break;
    }
    default:
      return null;
  }
  if (next === date || !next.startsWith(`${at.year}-`)) return null;
  return next;
}

/** The holidays whose layer is on. */
export function holidaysOnLayers(holidays: readonly Holiday[], layers: readonly HolidayScope[]): Holiday[] {
  const on = new Set(layers);
  return holidays.filter(holiday => on.has(holiday.scope));
}

/** The month (1 … 12) of a `YYYY-MM-DD` date. */
export function monthOf(date: string): number {
  return Number(date.slice(5, 7));
}
