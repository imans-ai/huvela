/**
 * How a member's days of a Collective Absence are written, as pure functions: the first days under
 * the collective's type, as many as the member holds, and the days beyond under the pack's
 * paid-leave type, at the end of the member's periods. No database, no clock.
 */
import { LocalDate } from '../../../../../kernel/time';

export interface DayStretch {
  readonly startsOn: LocalDate;
  /** Last day, inclusive. */
  readonly endsOn: LocalDate;
}

/** Calendar days of a stretch, both ends included. */
export const daysIn = (stretch: { readonly from: LocalDate; readonly to: LocalDate }): number => LocalDate.daysBetween(stretch.from, stretch.to) + 1;

const lengthOf = (stretch: DayStretch) => daysIn({ from: stretch.startsOn, to: stretch.endsOn });

/**
 * Splits the periods (in date order) so that their last `paidLeaveDays` go under paid leave: a
 * period that straddles the boundary is cut in two. `paidLeaveDays` is clamped to the days there are.
 */
export function splitDays(periods: readonly DayStretch[], paidLeaveDays: number): { readonly main: readonly DayStretch[]; readonly paid: readonly DayStretch[] } {
  const total = periods.reduce((sum, period) => sum + lengthOf(period), 0);
  let mainLeft = total - Math.min(Math.max(0, Math.floor(paidLeaveDays)), total);
  const main: DayStretch[] = [];
  const paid: DayStretch[] = [];
  for (const period of periods) {
    const length = lengthOf(period);
    if (mainLeft >= length) {
      main.push(period);
      mainLeft -= length;
    }
    else if (mainLeft > 0) {
      const lastMain = LocalDate.addDays(period.startsOn, mainLeft - 1);
      main.push({ startsOn: period.startsOn, endsOn: lastMain });
      paid.push({ startsOn: LocalDate.addDays(lastMain, 1), endsOn: period.endsOn });
      mainLeft = 0;
    }
    else {
      paid.push(period);
    }
  }
  return { main, paid };
}

/** The day the member is back: the day after their last day of the collective. */
export function returnOnOf(periods: readonly DayStretch[]): LocalDate | null {
  const last = periods.map(period => period.endsOn).sort().at(-1);
  return last ? LocalDate.addDays(last, 1) : null;
}

/** Checks the periods a Collective Absence is drafted with: sorted, each ending on or after its start, none overlapping. */
export function periodProblem(periods: readonly DayStretch[]): { readonly index: number; readonly rule: 'ends_before_start' | 'periods_overlap' } | null {
  for (let index = 0; index < periods.length; index += 1) {
    const period = periods[index]!;
    if (LocalDate.compare(period.endsOn, period.startsOn) < 0) return { index, rule: 'ends_before_start' };
    const previous = periods[index - 1];
    if (previous && LocalDate.compare(previous.endsOn, period.startsOn) >= 0) return { index, rule: 'periods_overlap' };
  }
  return null;
}
