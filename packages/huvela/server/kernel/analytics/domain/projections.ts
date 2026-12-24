import { Rate, Ratio } from '../../quantities';
import { LocalDate } from '../../time';
import type { Period } from './periods';

export const PROJECTION_MONTHS = 12;

export function projectionMonths(on: LocalDate): readonly Period[] {
  return Array.from({ length: PROJECTION_MONTHS }, (_, index) => {
    const from = LocalDate.addMonths(LocalDate.startOfMonth(on), index + 1);
    return { from, to: LocalDate.endOfMonth(from) };
  });
}

/** Intervals are confirmed starts or today's stock, ending only on a recorded last active day. */
export function recordedFuture(months: readonly Period[], stock: readonly { from: LocalDate; through: LocalDate | null; value: number | null }[]): readonly (number | null)[] {
  return months.map(({ to }) => {
    let total = Rate.zero;
    for (const row of stock) {
      if (row.from > to || (row.through !== null && row.through < to)) continue;
      if (row.value === null) return null;
      total = total.plus(Rate.parse(String(row.value)));
    }
    return Number(total.toDecimalString());
  });
}

export function runRate(history: readonly (number | null)[]): number | null {
  const window = history.slice(-3);
  let sum = Rate.zero;
  if (window.length < 3) return null;
  for (const value of window) {
    if (value === null) return null;
    sum = sum.plus(Rate.fromFloat(value, { scale: 12 }));
  }
  return Number(sum.times(Ratio.of(1, 3)).round({ scale: 12, mode: 'half_even', point: 'projection' }).toDecimalString());
}

export function samePeriodLastYear(months: readonly Period[], history: ReadonlyMap<LocalDate, number | null>): readonly (number | null)[] {
  return months.map(({ from }) => history.size < 13 ? null : history.get(LocalDate.addMonths(from, -12)) ?? null);
}

export function attritionAssumption(stock: readonly (number | null)[], averageHeadcount: number, exits: number): readonly (number | null)[] | null {
  if (averageHeadcount < 30 || exits < 5) return null;
  const monthlyRetention = Math.max(0, 1 - exits / averageHeadcount / PROJECTION_MONTHS);
  return stock.map((value, index) => value === null ? null : Math.round(value * monthlyRetention ** (index + 1)));
}
