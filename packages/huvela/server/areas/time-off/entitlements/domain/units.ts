/**
 * Counting time off in its unit: a type has one unit, `calendar_days`, `working_days` or `hours`,
 * and a period is local dates with a day part. The quantity is computed from what each date is
 * (working or not, scheduled hours, a holiday) and kept with its basis, so it can be explained and
 * recomputed when the work pattern changes.
 *
 * - A calendar-day unit counts every date; a working-day unit skips non-working days and holidays;
 *   an hours unit counts the scheduled hours.
 * - A half day is half of that date's share (a day, or its scheduled hours), never four hours.
 * - An interval counts its own length in hours, capped by the date's scheduled hours; on a day unit
 *   it is the fraction of the scheduled day, rounded to the hour's hundredth.
 * - A date whose facts are unknown makes the whole count `unknown`, never zero.
 */
import { LocalDate, LocalTime } from '../../../../kernel/time';
import { Quantity } from './quantity';

export const UNITS = ['calendar_days', 'working_days', 'hours'] as const;
export type Unit = (typeof UNITS)[number];

export const DAY_PARTS = ['full', 'first_half', 'second_half', 'interval'] as const;
export type DayPart = (typeof DAY_PARTS)[number];

/** Where a date's facts came from: the work-pattern port, or the calendar fallback (shown as "assumed"). */
export const DAY_SOURCES = ['work_pattern', 'calendar_assumed'] as const;
export type DaySource = (typeof DAY_SOURCES)[number];

/** What one date is for one relationship. */
export interface DayFacts {
  readonly date: LocalDate;
  readonly working: boolean;
  /** Scheduled hours that day, exact; `"0"` on a day off. */
  readonly scheduledHours: Quantity;
  readonly holiday: boolean;
  readonly source: DaySource;
}

/** One period of a request or an absence: whole local dates, or one date's part. */
export interface Period {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly dayPart: DayPart;
  /** For `interval`: local times of the one date. */
  readonly startTime?: LocalTime | null;
  readonly endTime?: LocalTime | null;
}

/** One counted date. */
export interface CountedDay {
  readonly date: LocalDate;
  readonly quantity: Quantity;
  readonly reason: 'counted' | 'not_working' | 'holiday' | 'part';
}

export type Count
  = | { readonly state: 'known'; readonly quantity: Quantity; readonly unit: Unit; readonly assumed: boolean; readonly days: readonly CountedDay[] }
    | { readonly state: 'unknown'; readonly unit: Unit; readonly missing: readonly LocalDate[] };

/** Every date of a period, first to last. */
export function datesOf(period: Pick<Period, 'startsOn' | 'endsOn'>): LocalDate[] {
  const dates: LocalDate[] = [];
  for (let date = period.startsOn; LocalDate.compare(date, period.endsOn) <= 0; date = LocalDate.addDays(date, 1)) dates.push(date);
  return dates;
}

/** Problems of a period's shape, as error keys; empty when it is well formed. */
export function periodProblems(period: Period, options: { partialAllowed: boolean }): string[] {
  const problems: string[] = [];
  if (LocalDate.compare(period.startsOn, period.endsOn) > 0) problems.push('ends_before_start');
  if (period.dayPart !== 'full') {
    if (!options.partialAllowed) problems.push('partial_not_allowed');
    if (period.startsOn !== period.endsOn) problems.push('partial_spans_days');
  }
  if (period.dayPart === 'interval') {
    if (!period.startTime || !period.endTime) problems.push('interval_times_required');
    else if (LocalTime.compare(period.startTime, period.endTime) >= 0) problems.push('interval_ends_before_start');
  }
  return problems;
}

/** Hours between two local times of one date, as an exact quantity with minute precision. */
export function hoursBetween(start: LocalTime, end: LocalTime): Quantity {
  const minutes = (time: LocalTime) => {
    const [hours = '0', mins = '0'] = time.split(':');
    return Number(hours) * 60 + Number(mins);
  };
  return Quantity.scale(Quantity.of(minutes(end) - minutes(start)), 1, 60, '0.01' as Quantity, 'nearest');
}

function share(unit: Unit, day: DayFacts, period: Period): CountedDay {
  const date = day.date;
  if (unit === 'working_days' || unit === 'hours') {
    if (day.holiday) return { date, quantity: Quantity.zero, reason: 'holiday' };
    if (!day.working) return { date, quantity: Quantity.zero, reason: 'not_working' };
  }
  const whole = unit === 'hours' ? day.scheduledHours : Quantity.of(1);
  if (period.dayPart === 'full') return { date, quantity: whole, reason: 'counted' };
  if (period.dayPart === 'first_half' || period.dayPart === 'second_half') {
    return { date, quantity: Quantity.scale(whole, 1, 2, '0.01' as Quantity, 'nearest'), reason: 'part' };
  }
  const length = period.startTime && period.endTime ? hoursBetween(period.startTime, period.endTime) : Quantity.zero;
  const hours = Quantity.isPositive(day.scheduledHours) ? Quantity.min(length, day.scheduledHours) : length;
  if (unit === 'hours') return { date, quantity: hours, reason: 'part' };
  if (!Quantity.isPositive(day.scheduledHours)) return { date, quantity: Quantity.zero, reason: 'not_working' };
  const fraction = Quantity.ratio(hours, day.scheduledHours, '0.01' as Quantity, 'nearest');
  return { date, quantity: Quantity.min(fraction, Quantity.of(1)), reason: 'part' };
}

/**
 * The quantity of periods in a unit, from the facts of each date. A date without facts makes the
 * count `unknown`; `assumed` says that at least one date came from the calendar fallback.
 */
export function countPeriods(unit: Unit, periods: readonly Period[], facts: ReadonlyMap<LocalDate, DayFacts>): Count {
  const days: CountedDay[] = [];
  const missing: LocalDate[] = [];
  let assumed = false;
  for (const period of periods) {
    for (const date of datesOf(period)) {
      const day = facts.get(date);
      if (!day) {
        if (unit !== 'calendar_days' || period.dayPart === 'interval') {
          missing.push(date);
          continue;
        }
        days.push(share(unit, { date, working: true, scheduledHours: Quantity.zero, holiday: false, source: 'calendar_assumed' }, period));
        continue;
      }
      if (day.source === 'calendar_assumed' && unit !== 'calendar_days') assumed = true;
      days.push(share(unit, day, period));
    }
  }
  if (missing.length > 0) return { state: 'unknown', unit, missing };
  return { state: 'known', unit, quantity: Quantity.sum(days.map(day => day.quantity)), assumed, days };
}

/** Whether two periods share a date (whole days) or an overlapping interval of one date. */
export function periodsOverlap(a: Period, b: Period): boolean {
  if (LocalDate.compare(a.endsOn, b.startsOn) < 0 || LocalDate.compare(b.endsOn, a.startsOn) < 0) return false;
  if (a.dayPart === 'full' || b.dayPart === 'full') return true;
  if (a.dayPart === 'interval' && b.dayPart === 'interval' && a.startTime && a.endTime && b.startTime && b.endTime) {
    return LocalTime.compare(a.startTime, b.endTime) < 0 && LocalTime.compare(b.startTime, a.endTime) < 0;
  }
  return a.dayPart === b.dayPart || a.dayPart === 'interval' || b.dayPart === 'interval';
}
