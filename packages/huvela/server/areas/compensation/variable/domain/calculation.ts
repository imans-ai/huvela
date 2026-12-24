import { Money, Rate, Ratio, roundingPolicy } from '../../../../kernel/quantities';
import { LocalDate } from '../../../../kernel/time';

export type Fraction = readonly [number, number];
export interface Period { readonly from: LocalDate; readonly to: LocalDate }
export interface Point { readonly at: string; readonly payout: string }
export interface Measure {
  readonly code: string;
  readonly weight: string;
  readonly curve: readonly Point[];
  readonly fallback?: string;
  readonly gate?: string;
  readonly category?: string;
  readonly source?: 'manual' | 'import' | 'goals';
  readonly scope?: 'company' | 'unit' | 'individual';
}

export type Shape
  = | { readonly kind: 'flat_amount'; readonly byGrade?: Readonly<Record<string, string>>; readonly byLevel?: Readonly<Record<string, string>>; readonly amount?: string }
    | { readonly kind: 'imported_amount' }
    | { readonly kind: 'target_x_curve'; readonly cap: string; readonly measures: readonly Measure[] }
    | { readonly kind: 'pool_distribution'; readonly amount: string; readonly split: 'equal' | 'reference_pay' | 'target' | 'grade_points' };

export interface CalculationRow {
  readonly key: string;
  readonly grade?: string;
  readonly level?: string;
  readonly imported?: string | null;
  readonly target?: string;
  readonly referencePay?: string;
  readonly gradePoints?: string;
  readonly fraction?: Fraction;
  readonly results?: Readonly<Record<string, string | null>>;
}

export interface CalculationLine { readonly key: string; readonly amount: string | null; readonly missing: readonly string[] }

export function proration(unit: 'none' | 'days' | 'months', period: Period, service: Period): Fraction {
  if (unit === 'none') return [1, 1];
  const count = unit === 'days'
    ? (from: LocalDate, to: LocalDate) => LocalDate.daysBetween(from, to) + 1
    : (from: LocalDate, to: LocalDate) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
  const from = period.from > service.from ? period.from : service.from;
  const to = period.to < service.to ? period.to : service.to;
  return [to < from ? 0 : count(from, to), count(period.from, period.to)];
}

function curvePayout(curve: readonly Point[], result: Rate): Rate {
  let previous: { at: Rate; payout: Rate } | undefined;
  for (const point of curve) {
    const at = Rate.parse(point.at);
    const payout = Rate.parse(point.payout);
    if (result.compare(at) < 0) {
      if (!previous) return Rate.zero;
      const places = Math.max(result.toDecimalString().split('.')[1]?.length ?? 0, point.at.split('.')[1]?.length ?? 0, previous.at.toDecimalString().split('.')[1]?.length ?? 0);
      const integer = (rate: Rate) => BigInt(rate.toDecimalString().replace('.', '').padEnd(rate.toDecimalString().replace('.', '').length + places - (rate.toDecimalString().split('.')[1]?.length ?? 0), '0'));
      return previous.payout.plus(payout.minus(previous.payout).times(Ratio.of(integer(result) - integer(previous.at), integer(at) - integer(previous.at))));
    }
    previous = { at, payout };
  }
  return previous?.payout ?? Rate.zero;
}

function factor(row: CalculationRow): Ratio {
  return Ratio.of(...(row.fraction ?? [1, 1]));
}

export function roundAward(amount: Money): Money {
  return amount.round(roundingPolicy({ point: 'award', scale: amount.currency.exponent, mode: 'half_even' }));
}

export function calculate(currency: string, shape: Shape, rows: readonly CalculationRow[]): CalculationLine[] {
  const sorted = [...rows].sort((a, b) => a.key.localeCompare(b.key));
  const money = (amount: string) => Money.parse(amount, currency);
  const missing = (key: string, ...codes: string[]): CalculationLine => ({ key, amount: null, missing: codes });
  const amount = (key: string, value: Money): CalculationLine => ({ key, amount: roundAward(value).toDecimalString(), missing: [] });
  if (shape.kind === 'pool_distribution') {
    const basis = sorted.map(row => shape.split === 'equal' ? '1' : shape.split === 'reference_pay' ? row.referencePay : shape.split === 'grade_points' ? row.gradePoints : row.target);
    if (basis.some(value => value === undefined)) return sorted.map(row => missing(row.key, shape.split));
    if (!sorted.length) return [];
    const weights = sorted.map((row, index) => Rate.parse(basis[index] ?? '0').times(factor(row)));
    if (weights.every(weight => weight.isZero())) return sorted.map(row => missing(row.key, 'pool_weights'));
    const allocated = roundAward(money(shape.amount)).allocate(weights);
    return sorted.map((row, index) => amount(row.key, allocated[index] ?? Money.zero(currency)));
  }
  return sorted.map((row) => {
    switch (shape.kind) {
      case 'flat_amount': {
        const flat = (row.grade && Object.hasOwn(shape.byGrade ?? {}, row.grade) ? shape.byGrade?.[row.grade] : undefined)
          ?? (row.level && Object.hasOwn(shape.byLevel ?? {}, row.level) ? shape.byLevel?.[row.level] : undefined) ?? shape.amount;
        return flat === undefined ? missing(row.key, 'flat_amount') : amount(row.key, money(flat).times(factor(row)));
      }
      case 'imported_amount': return row.imported == null ? missing(row.key, 'imported_amount') : amount(row.key, money(row.imported));
      case 'target_x_curve': {
        const absent: string[] = row.target === undefined ? ['target'] : [];
        let sum = Rate.zero;
        let gatePassed = true;
        for (const measure of shape.measures) {
          const result = row.results && Object.hasOwn(row.results, measure.code) ? row.results[measure.code] : undefined;
          // An explicit null attainment must be decided, even if other missing readings have a fallback.
          const value = result === undefined ? measure.fallback : result;
          if (value == null) {
            absent.push(measure.code);
            continue;
          }
          const achievement = Rate.parse(value);
          if (measure.gate !== undefined && achievement.compare(Rate.parse(measure.gate)) < 0) gatePassed = false;
          sum = sum.plus(curvePayout(measure.curve, achievement).times(Rate.parse(measure.weight)));
        }
        if (absent.length) return missing(row.key, ...absent);
        const cap = Rate.parse(shape.cap);
        const payout = !gatePassed ? Rate.zero : sum.compare(cap) > 0 ? cap : sum;
        return amount(row.key, money(row.target ?? '0').times(payout).times(factor(row)));
      }
    }
  });
}
