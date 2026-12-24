/**
 * The four time types of ADR 0013 as branded strings in their wire form, and the arithmetic on
 * them. Strings compare and key maps directly and cross the API unchanged; the brand means a
 * value was validated. No `Date` anywhere: day numbers for the calendar, epoch milliseconds for
 * instants, `Intl` for time-zone offsets.
 */
import { z } from 'zod';
import { HuvelaError } from '../../errors';
import { Duration } from '../../quantities';
import {
  MS_PER_DAY, MS_PER_SECOND, civilFromDays, daysFromCivil, daysInMonth, formatCivil, isLeapYear, isValidCivil, pad,
  type CivilDate,
} from './civil';

declare const localDateBrand: unique symbol;
declare const instantBrand: unique symbol;
declare const localTimeBrand: unique symbol;
declare const timeZoneBrand: unique symbol;

/** A calendar date with no zone, `"2026-11-14"`: effective dates, birth dates. Postgres `date`. */
export type LocalDate = string & { readonly [localDateBrand]: true };
/** A moment, as a UTC ISO string with milliseconds, `"2026-11-14T13:05:00.000Z"`. Postgres `timestamptz`. */
export type Instant = string & { readonly [instantBrand]: true };
/** A wall-clock time of day, `"22:00:00"`. Postgres `time`. */
export type LocalTime = string & { readonly [localTimeBrand]: true };
/** An IANA time zone, `"America/Sao_Paulo"`. */
export type TimeZone = string & { readonly [timeZoneBrand]: true };

/** ISO day of week: 1 is Monday, 7 is Sunday. */
export type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** How to read a wall-clock time that a zone skips (a gap) or shows twice (an overlap). */
export type Disambiguation = 'compatible' | 'earlier' | 'later' | 'reject';

function invalid(expected: string): never {
  throw new HuvelaError('invalid_input', { message: `Expected ${expected}`, details: { expected } });
}

function stringSchema<T>(parse: (text: string) => T, message: string) {
  return z.string().transform((text, ctx) => {
    try {
      return parse(text);
    }
    catch {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
  });
}

const sign = (value: number): -1 | 0 | 1 => (value < 0 ? -1 : value > 0 ? 1 : 0);

// ---------------------------------------------------------------------------------------------
// Local date

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function civilOf(date: LocalDate): CivilDate {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return { year, month, day };
}

function fromCivil(civil: CivilDate): LocalDate {
  if (!isValidCivil(civil)) invalid('a calendar date from 0001-01-01 to 9999-12-31');
  return formatCivil(civil) as LocalDate;
}

const dayNumber = (date: LocalDate) => daysFromCivil(civilOf(date));
const fromDayNumber = (days: number) => fromCivil(civilFromDays(days));

function addMonthsClamped(date: LocalDate, months: number): LocalDate {
  if (!Number.isSafeInteger(months)) throw new RangeError(`Months must be a whole number, not ${months}`);
  const { year, month, day } = civilOf(date);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = index - targetYear * 12 + 1;
  return fromCivil({ year: targetYear, month: targetMonth, day: Math.min(day, daysInMonth(targetYear, targetMonth)) });
}

function parseLocalDate(text: string): LocalDate {
  const match = typeof text === 'string' ? LOCAL_DATE.exec(text) : null;
  if (!match) invalid('a date as YYYY-MM-DD');
  return fromCivil({ year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) });
}

export const LocalDate = {
  /** Read `"YYYY-MM-DD"`, refusing impossible dates (2025-02-29) with `invalid_input`. */
  parse: parseLocalDate,
  is(text: unknown): text is LocalDate {
    if (typeof text !== 'string') return false;
    const match = LOCAL_DATE.exec(text);
    return match !== null && isValidCivil({ year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) });
  },
  of(year: number, month: number, day: number): LocalDate {
    return fromCivil({ year, month, day });
  },
  parts(date: LocalDate): CivilDate {
    return civilOf(date);
  },
  addDays(date: LocalDate, days: number): LocalDate {
    if (!Number.isSafeInteger(days)) throw new RangeError(`Days must be a whole number, not ${days}`);
    return fromDayNumber(dayNumber(date) + days);
  },
  /** Calendar months; a day the target month lacks becomes its last day (Jan 31 + 1 month = Feb 28 or 29). */
  addMonths: addMonthsClamped,
  /** Calendar years; Feb 29 becomes Feb 28 in a common year. */
  addYears(date: LocalDate, years: number): LocalDate {
    if (!Number.isSafeInteger(years)) throw new RangeError(`Years must be a whole number, not ${years}`);
    return addMonthsClamped(date, years * 12);
  },
  /** Days from `from` to `to`: positive when `to` is later. */
  daysBetween(from: LocalDate, to: LocalDate): number {
    return dayNumber(to) - dayNumber(from);
  },
  compare(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
    return a < b ? -1 : a > b ? 1 : 0;
  },
  isBefore: (a: LocalDate, b: LocalDate) => a < b,
  isAfter: (a: LocalDate, b: LocalDate) => a > b,
  min: (a: LocalDate, b: LocalDate) => (a <= b ? a : b),
  max: (a: LocalDate, b: LocalDate) => (a >= b ? a : b),
  dayOfWeek(date: LocalDate): DayOfWeek {
    // 1970-01-01 was a Thursday (ISO 4).
    return ((((dayNumber(date) + 3) % 7) + 7) % 7 + 1) as DayOfWeek;
  },
  startOfMonth(date: LocalDate): LocalDate {
    const { year, month } = civilOf(date);
    return fromCivil({ year, month, day: 1 });
  },
  endOfMonth(date: LocalDate): LocalDate {
    const { year, month } = civilOf(date);
    return fromCivil({ year, month, day: daysInMonth(year, month) });
  },
  daysInMonth,
  isLeapYear,
  /** A zod schema for a local date on the wire. */
  get schema() {
    return stringSchema(parseLocalDate, 'Expected a date as YYYY-MM-DD');
  },
};

// ---------------------------------------------------------------------------------------------
// Local time of day

const LOCAL_TIME = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

function fromSecondOfDay(seconds: number): LocalTime {
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds >= 86_400) invalid('a second of the day from 0 to 86399');
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` as LocalTime;
}

const secondOfDay = (time: LocalTime) => {
  const [hours, minutes, seconds] = time.split(':').map(Number) as [number, number, number];
  return hours * 3600 + minutes * 60 + seconds;
};

function parseLocalTime(text: string): LocalTime {
  const match = typeof text === 'string' ? LOCAL_TIME.exec(text) : null;
  if (!match) invalid('a time of day as HH:MM or HH:MM:SS');
  const [hours, minutes, seconds] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  if (hours > 23 || minutes > 59 || seconds > 59) invalid('a time of day from 00:00:00 to 23:59:59');
  return fromSecondOfDay(hours * 3600 + minutes * 60 + seconds);
}

export const LocalTime = {
  /** Read `"HH:MM"` or `"HH:MM:SS"` (a fraction of a second is dropped); written as `"HH:MM:SS"`. */
  parse: parseLocalTime,
  of(hours: number, minutes: number, seconds = 0): LocalTime {
    if (![hours, minutes, seconds].every(Number.isInteger) || hours > 23 || minutes > 59 || seconds > 59 || Math.min(hours, minutes, seconds) < 0) {
      invalid('a time of day from 00:00:00 to 23:59:59');
    }
    return fromSecondOfDay(hours * 3600 + minutes * 60 + seconds);
  },
  midnight: '00:00:00' as LocalTime,
  /** Seconds since midnight. */
  secondOfDay,
  fromSecondOfDay,
  compare(a: LocalTime, b: LocalTime): -1 | 0 | 1 {
    return a < b ? -1 : a > b ? 1 : 0;
  },
  get schema() {
    return stringSchema(parseLocalTime, 'Expected a time of day as HH:MM or HH:MM:SS');
  },
};

// ---------------------------------------------------------------------------------------------
// Time zone

const ZONE_NAME = /^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', era: 'short',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formatters.set(zone, formatter);
  }
  return formatter;
}

function parseTimeZone(text: string): TimeZone {
  if (typeof text !== 'string' || !ZONE_NAME.test(text)) invalid('an IANA time zone such as America/Sao_Paulo');
  try {
    formatterFor(text);
  }
  catch {
    invalid('an IANA time zone such as America/Sao_Paulo');
  }
  return text as TimeZone;
}

export const TimeZone = {
  /** Read an IANA zone name (`"America/Manaus"`, `"UTC"`), refusing unknown zones and bare offsets. */
  parse: parseTimeZone,
  utc: 'UTC' as TimeZone,
  get schema() {
    return stringSchema(parseTimeZone, 'Expected an IANA time zone such as America/Sao_Paulo');
  },
};

/** The wall clock of `zone` at `epochMs` (truncated to the second), as milliseconds on a UTC scale. */
function wallClockMs(epochMs: number, zone: TimeZone): number {
  const parts: Record<string, string> = {};
  for (const part of formatterFor(zone).formatToParts(epochMs)) parts[part.type] = part.value;
  const year = parts.era === 'BC' || parts.era === 'B' ? 1 - Number(parts.year) : Number(parts.year);
  const days = daysFromCivil({ year, month: Number(parts.month), day: Number(parts.day) });
  return days * MS_PER_DAY + (Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)) * MS_PER_SECOND;
}

/** The zone's UTC offset at an instant, in seconds (east positive). */
function offsetSecondsAt(epochMs: number, zone: TimeZone): number {
  const whole = Math.floor(epochMs / MS_PER_SECOND) * MS_PER_SECOND;
  return (wallClockMs(whole, zone) - whole) / MS_PER_SECOND;
}

// ---------------------------------------------------------------------------------------------
// Instant

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}(?::?\d{2})?)$/i;
const MIN_MS = daysFromCivil({ year: 1, month: 1, day: 1 }) * MS_PER_DAY;
const MAX_MS = (daysFromCivil({ year: 9999, month: 12, day: 31 }) + 1) * MS_PER_DAY - 1;

function fromEpochMs(epochMs: number): Instant {
  if (!Number.isSafeInteger(epochMs) || epochMs < MIN_MS || epochMs > MAX_MS) invalid('an instant from year 0001 to 9999');
  const days = Math.floor(epochMs / MS_PER_DAY);
  const rest = epochMs - days * MS_PER_DAY;
  const time = fromSecondOfDay(Math.floor(rest / MS_PER_SECOND));
  return `${formatCivil(civilFromDays(days))}T${time}.${pad(rest % MS_PER_SECOND, 3)}Z` as Instant;
}

function toEpochMs(instant: Instant): number {
  const date = civilOf(instant.slice(0, 10) as LocalDate);
  return daysFromCivil(date) * MS_PER_DAY + secondOfDay(instant.slice(11, 19) as LocalTime) * MS_PER_SECOND + Number(instant.slice(20, 23));
}

function offsetMs(text: string): number {
  if (text.toUpperCase() === 'Z') return 0;
  const digits = text.slice(1).replace(':', '');
  const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || 0);
  return (text.startsWith('-') ? -1 : 1) * minutes * 60_000;
}

function fromLocal(date: LocalDate, time: LocalTime, zone: TimeZone, disambiguation: Disambiguation = 'compatible'): Instant {
  const wall = dayNumber(date) * MS_PER_DAY + secondOfDay(time) * MS_PER_SECOND;
  // A zone changes its offset at most once within a day either side, so the offsets a day
  // before and a day after are the only candidates.
  const before = offsetSecondsAt(wall - MS_PER_DAY, zone) * MS_PER_SECOND;
  const after = offsetSecondsAt(wall + MS_PER_DAY, zone) * MS_PER_SECOND;
  const candidates = [...new Set([wall - before, wall - after])]
    .filter(epoch => wallClockMs(epoch, zone) === wall)
    .sort((a, b) => a - b);
  if (candidates.length === 1) return fromEpochMs(candidates[0]!);
  if (candidates.length > 1) {
    if (disambiguation === 'reject') invalid(`a wall-clock time that ${zone} shows once on ${date}`);
    return fromEpochMs(disambiguation === 'later' ? candidates.at(-1)! : candidates[0]!);
  }
  // A gap: the zone skips this wall-clock time.
  if (disambiguation === 'reject') invalid(`a wall-clock time that exists in ${zone} on ${date}`);
  return fromEpochMs(disambiguation === 'earlier' ? wall - after : wall - before);
}

function parseInstant(text: string): Instant {
  const match = typeof text === 'string' ? INSTANT.exec(text) : null;
  if (!match) invalid('an ISO 8601 date-time with an offset');
  const date = parseLocalDate(`${match[1]}-${match[2]}-${match[3]}`);
  const time = parseLocalTime(`${match[4]}:${match[5]}:${match[6] ?? '00'}`);
  const millis = Number((match[7] ?? '').padEnd(3, '0').slice(0, 3));
  return fromEpochMs(dayNumber(date) * MS_PER_DAY + secondOfDay(time) * MS_PER_SECOND + millis - offsetMs(match[8]!));
}

const CANONICAL_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const Instant = {
  /**
   * Read an ISO 8601 date-time with an offset (`Z`, `+03:00`, `-0300`, `+00`) and normalise it to
   * UTC with milliseconds. Fractions beyond the millisecond are dropped. Postgres' text form
   * (`"2026-11-14 13:05:00+00"`) is accepted.
   */
  parse: parseInstant,
  /** Whether `text` is already an Instant in its canonical form. */
  is(text: unknown): text is Instant {
    if (typeof text !== 'string' || !CANONICAL_INSTANT.test(text)) return false;
    try {
      return parseInstant(text) === text;
    }
    catch {
      return false;
    }
  },
  fromEpochMilliseconds: fromEpochMs,
  toEpochMilliseconds: toEpochMs,
  plus(instant: Instant, duration: Duration): Instant {
    return fromEpochMs(toEpochMs(instant) + duration.toSeconds() * MS_PER_SECOND);
  },
  minus(instant: Instant, duration: Duration): Instant {
    return fromEpochMs(toEpochMs(instant) - duration.toSeconds() * MS_PER_SECOND);
  },
  /** Elapsed time from `from` to `to` in whole seconds (a fraction is dropped toward zero). */
  durationBetween(from: Instant, to: Instant): Duration {
    return Duration.seconds(Math.trunc((toEpochMs(to) - toEpochMs(from)) / MS_PER_SECOND));
  },
  compare(a: Instant, b: Instant): -1 | 0 | 1 {
    return sign(toEpochMs(a) - toEpochMs(b));
  },
  isBefore: (a: Instant, b: Instant) => toEpochMs(a) < toEpochMs(b),
  isAfter: (a: Instant, b: Instant) => toEpochMs(a) > toEpochMs(b),
  /** The wall clock of `zone` at an instant: date, time of day and UTC offset in seconds. */
  inZone(instant: Instant, zone: TimeZone): { date: LocalDate; time: LocalTime; offsetSeconds: number } {
    const epoch = toEpochMs(instant);
    const wall = wallClockMs(epoch, zone);
    const days = Math.floor(wall / MS_PER_DAY);
    return {
      date: fromDayNumber(days),
      time: fromSecondOfDay(Math.floor((wall - days * MS_PER_DAY) / MS_PER_SECOND)),
      offsetSeconds: offsetSecondsAt(epoch, zone),
    };
  },
  /**
   * The instant a wall-clock date and time denote in `zone`. In a gap (the clock jumps forward)
   * `compatible` and `later` move forward by the gap's length and `earlier` back; in an overlap
   * (the clock falls back) `compatible` and `earlier` take the first occurrence. `reject` refuses
   * both with `invalid_input`.
   */
  fromLocal,
  /** The first instant of a date in `zone` (not always midnight: some zones skip it). */
  startOfDay(date: LocalDate, zone: TimeZone): Instant {
    return fromLocal(date, LocalTime.midnight, zone, 'compatible');
  },
  get schema() {
    return stringSchema(parseInstant, 'Expected an ISO 8601 date-time with an offset');
  },
};
