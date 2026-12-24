/**
 * The dates a headcount trend is counted on: the last day of each of the months before the current
 * one, and today for the current month, which has not ended yet. Pure.
 */
import { LocalDate } from '../../../../../kernel/time';

/** One point of the trend: its month (`YYYY-MM`) and the day it is counted on. */
export interface HeadcountDay {
  readonly month: string;
  readonly on: LocalDate;
}

/** The `months` points ending with today's month, oldest first. */
export function headcountDays(today: LocalDate, months: number): HeadcountDay[] {
  if (!Number.isSafeInteger(months) || months < 1) throw new RangeError(`A trend counts at least one month, not ${months}`);
  const current = LocalDate.startOfMonth(today);
  return Array.from({ length: months }, (_, index) => {
    const first = LocalDate.addMonths(current, index - months + 1);
    const on = index === months - 1 ? today : LocalDate.endOfMonth(first);
    return { month: first.slice(0, 7), on };
  });
}
