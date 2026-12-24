/**
 * Half-open intervals of local dates (ADR 0006): `[from, to)`, where `to` is the first day the
 * value no longer holds and `null` means it holds with no end.
 */
import type { LocalDate } from '../../time';

export interface Interval {
  readonly from: LocalDate;
  /** The first day outside the interval; `null` when it has no end. */
  readonly to: LocalDate | null;
}

/** Whether `date` falls inside `interval`. */
export function contains(interval: Interval, date: LocalDate): boolean {
  return interval.from <= date && (interval.to === null || date < interval.to);
}

/** Whether two intervals share at least one day. */
export function overlaps(a: Interval, b: Interval): boolean {
  return (b.to === null || a.from < b.to) && (a.to === null || b.from < a.to);
}

/** Whether `to` (or no end) comes after `from`: an interval holds at least one day. */
export function isNonEmpty(interval: Interval): boolean {
  return interval.to === null || interval.from < interval.to;
}

/** The earlier of two ends, where `null` (no end) is the latest. */
export function earlierEnd(a: LocalDate | null, b: LocalDate | null): LocalDate | null {
  if (a === null) return b;
  if (b === null) return a;
  return a <= b ? a : b;
}
