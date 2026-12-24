/**
 * Cutting Time Periods from a Time Period Calendar, as pure functions.
 *
 * A calendar starts its periods on day `startDay` of each month (1: calendar months; 26: the 26th to
 * the 25th). An Operational Day belongs to the period that contains its date. The competence is the
 * month of the period's last day (`end_month`) or of its first (`start_month`). The review deadline
 * and the closing date are counted in days after the period's last day.
 */
import { LocalDate } from '../../../../kernel/time';
import type { CompetenceRule } from '../schema';

export interface CalendarRule {
  readonly startDay: number;
  readonly competenceRule: CompetenceRule;
  readonly reviewDays: number;
  readonly closingDays: number;
}

export interface PeriodRange {
  readonly startsOn: LocalDate;
  /** Inclusive. */
  readonly endsOn: LocalDate;
  /** `YYYY-MM`. */
  readonly competence: string;
  readonly reviewDeadline: LocalDate;
  readonly closingDate: LocalDate;
}

export type PeriodState = 'open' | 'in_review' | 'closed';

/** The rule's first problem, as a refusal code with the field it names, or `null`. */
export function checkRule(rule: CalendarRule): { readonly rule: string; readonly field: string } | null {
  if (!Number.isInteger(rule.startDay) || rule.startDay < 1 || rule.startDay > 28) return { rule: 'start_day_out_of_range', field: 'startDay' };
  if (!Number.isInteger(rule.reviewDays) || rule.reviewDays < 0 || rule.reviewDays > 31) return { rule: 'review_days_out_of_range', field: 'reviewDays' };
  if (!Number.isInteger(rule.closingDays) || rule.closingDays < rule.reviewDays || rule.closingDays > 45) return { rule: 'closing_days_out_of_range', field: 'closingDays' };
  return null;
}

const competenceOf = (date: LocalDate) => date.slice(0, 7);

/** The period of a calendar that contains a date. */
export function periodContaining(rule: CalendarRule, date: LocalDate): PeriodRange {
  const { year, month, day } = LocalDate.parts(date);
  const thisMonthStart = LocalDate.of(year, month, rule.startDay);
  const startsOn = day >= rule.startDay ? thisMonthStart : LocalDate.addMonths(thisMonthStart, -1);
  const endsOn = LocalDate.addDays(LocalDate.addMonths(startsOn, 1), -1);
  return {
    startsOn,
    endsOn,
    competence: competenceOf(rule.competenceRule === 'end_month' ? endsOn : startsOn),
    reviewDeadline: LocalDate.addDays(endsOn, rule.reviewDays),
    closingDate: LocalDate.addDays(endsOn, rule.closingDays),
  };
}

/** The period after one. */
export function nextPeriod(rule: CalendarRule, period: Pick<PeriodRange, 'endsOn'>): PeriodRange {
  return periodContaining(rule, LocalDate.addDays(period.endsOn, 1));
}

/**
 * The periods from the one containing `from` to the one containing `to`, oldest first, at most
 * `limit` of the newest (a calendar saved with a date long past does not open years of periods).
 */
export function periodsBetween(rule: CalendarRule, from: LocalDate, to: LocalDate, limit = 3): PeriodRange[] {
  const out: PeriodRange[] = [];
  for (let period = periodContaining(rule, from); period.startsOn <= to; period = nextPeriod(rule, period)) out.push(period);
  return out.slice(-limit);
}

/** A period's state on a date: `open` until its last day, `in_review` from it, `closed` once every sheet closed. */
export function periodState(period: { readonly endsOn: LocalDate; readonly closedAt: string | null }, on: LocalDate): PeriodState {
  if (period.closedAt !== null) return 'closed';
  return on >= period.endsOn ? 'in_review' : 'open';
}
