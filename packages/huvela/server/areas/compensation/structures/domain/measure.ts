/**
 * Measuring pay against a range. Reference Pay is compared in the structure's currency and basis at
 * full-time equivalent: the contractual amount is scaled from the contract's weekly hours to the
 * structure's reference hours, then converted to the structure's basis (hours through the monthly
 * divisor, a year through the payments in a year). Compa-ratio is Reference Pay ÷ midpoint; Range
 * Position is (Reference Pay − minimum) ÷ (maximum − minimum), not clamped. Each answer that cannot
 * be computed says why, never zero. Pure.
 */
import type { PayBasis, RangeContent } from '../schema';
import { ONE, type Scaled, compare, divide, format, isDecimal, minus, parse, times } from './decimal';

export interface StructureBasis {
  readonly currency: string;
  readonly basis: PayBasis;
  readonly referenceWeeklyHours: string;
  readonly monthlyDivisor: string | null;
  readonly paymentsPerYear: number;
}

export interface ContractPay {
  readonly amount: string;
  readonly currency: string;
  readonly basis: PayBasis;
  /** The contract's weekly hours; `null` when not recorded (then no FTE scaling is possible). */
  readonly weeklyHours: string | null;
}

export type Normalised
  = | { readonly status: 'normalised'; readonly amount: string; readonly fteFactor: string }
    | { readonly status: 'unavailable'; readonly reason: 'currency_mismatch' | 'no_divisor' | 'no_hours' };

/** The structure's monthly divisor (hours in a full-time month), when it has one. */
function monthlyHours(structure: StructureBasis): Scaled | null {
  if (structure.monthlyDivisor && isDecimal(structure.monthlyDivisor)) return parse(structure.monthlyDivisor);
  return null;
}

const payments = (structure: StructureBasis): Scaled => BigInt(structure.paymentsPerYear) * ONE;

/** A full-time amount in one basis as a monthly amount; `null` when hours need a divisor there is none of. */
export function toMonthly(amount: Scaled, basis: PayBasis, structure: StructureBasis): Scaled | null {
  if (basis === 'monthly') return amount;
  if (basis === 'annual') return divide(amount, payments(structure));
  const hours = monthlyHours(structure);
  return hours === null ? null : times(amount, hours);
}

function fromMonthly(amount: Scaled, basis: PayBasis, structure: StructureBasis): Scaled | null {
  if (basis === 'monthly') return amount;
  if (basis === 'annual') return times(amount, payments(structure));
  const hours = monthlyHours(structure);
  return hours === null ? null : divide(amount, hours);
}

/**
 * A contractual amount in the structure's currency and basis, at full-time equivalent. A monthly or
 * annual amount is first scaled from the contract's weekly hours to the structure's reference hours
 * (an hourly amount does not depend on the hours worked); the full-time amount is then converted
 * to the structure's basis through the monthly divisor or the payments in a year.
 */
export function normalise(pay: ContractPay, structure: StructureBasis): Normalised {
  if (pay.currency !== structure.currency) return { status: 'unavailable', reason: 'currency_mismatch' };
  let amount = parse(pay.amount);
  let factor: Scaled = ONE;
  if (pay.basis !== 'hourly') {
    if (pay.weeklyHours === null || !isDecimal(pay.weeklyHours) || parse(pay.weeklyHours) <= 0n) return { status: 'unavailable', reason: 'no_hours' };
    factor = divide(parse(structure.referenceWeeklyHours), parse(pay.weeklyHours))!;
    amount = times(amount, factor);
  }
  if (pay.basis !== structure.basis) {
    const monthly = toMonthly(amount, pay.basis, structure);
    const converted = monthly === null ? null : fromMonthly(monthly, structure.basis, structure);
    if (converted === null) return { status: 'unavailable', reason: 'no_divisor' };
    amount = converted;
  }
  return { status: 'normalised', amount: format(amount, 2), fteFactor: format(factor, 4) };
}

export interface Position {
  /** Reference Pay ÷ midpoint, four places. */
  readonly compaRatio: string | null;
  /** (Reference Pay − minimum) ÷ (maximum − minimum), four places, not clamped; `null` for a zero-width range. */
  readonly rangePosition: string | null;
  readonly belowMinimum: boolean;
  readonly aboveMaximum: boolean;
  /** The Step whose value equals the pay, if any. */
  readonly stepCode: string | null;
}

/** Where a Reference Pay sits in a range. */
export function positionOf(referencePay: string, range: RangeContent): Position {
  const pay = parse(referencePay);
  const min = parse(range.min);
  const max = parse(range.max);
  const ratio = divide(pay, parse(range.midpoint));
  const width = minus(max, min);
  const position = width === 0n ? null : divide(minus(pay, min), width);
  return {
    compaRatio: ratio === null ? null : format(ratio, 4),
    rangePosition: position === null ? null : format(position, 4),
    belowMinimum: compare(pay, min) < 0,
    aboveMaximum: compare(pay, max) > 0,
    stepCode: range.steps.find(step => compare(parse(step.value), pay) === 0)?.code ?? null,
  };
}

/** The monthly amount it costs to bring a pay up to a minimum (zero when it is not below). */
export function gapToMinimum(referencePay: string, range: RangeContent): string {
  const gap = minus(parse(range.min), parse(referencePay));
  return format(gap > 0n ? gap : 0n, 2);
}
