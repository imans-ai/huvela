/**
 * Rate (a fraction: `0.5` is 50%) and Ratio (an exact quotient of two integers, such as days
 * worked over days in the month). Both are exact; neither is ever a JavaScript number.
 */
import { z } from 'zod';
import { HuvelaError } from '../../errors';
import {
  type Rational, ONE, ZERO, add, compare, fromFloat, multiply, parseDecimalOrThrow, rational,
  roundToScale, subtract, toBigInt, toDecimalString, type RoundingMode,
} from './rational';
import type { RoundingPolicy } from './rounding';

/** The exact value behind a quantity. Module-internal: the entry point does not export it. */
export const VALUE: unique symbol = Symbol('quantities.value');

export class Ratio {
  readonly [VALUE]: Rational;

  private constructor(value: Rational) {
    this[VALUE] = value;
  }

  /** `numerator / denominator`, exactly. Both are integers; the denominator is not zero. */
  static of(numerator: number | bigint, denominator: number | bigint = 1): Ratio {
    const d = toBigInt(denominator, 'A ratio denominator');
    if (d === 0n) throw new RangeError('A ratio denominator is not zero');
    return new Ratio(rational(toBigInt(numerator, 'A ratio numerator'), d));
  }

  get numerator(): bigint {
    return this[VALUE].n;
  }

  get denominator(): bigint {
    return this[VALUE].d;
  }

  times(other: Ratio): Ratio {
    return new Ratio(multiply(this[VALUE], other[VALUE]));
  }

  compare(other: Ratio): -1 | 0 | 1 {
    return compare(this[VALUE], other[VALUE]);
  }

  equals(other: Ratio): boolean {
    return this.compare(other) === 0;
  }

  toString(): string {
    return `${this.numerator}/${this.denominator}`;
  }
}

export class Rate {
  readonly [VALUE]: Rational;

  private constructor(value: Rational) {
    this[VALUE] = value;
  }

  static readonly zero = new Rate(ZERO);
  static readonly one = new Rate(ONE);

  /** A fraction from its decimal string: `"0.075"` is 7.5%. */
  static parse(fraction: string): Rate {
    return new Rate(parseDecimalOrThrow(fraction, 'rate'));
  }

  /** A rate from a percentage's decimal string: `"7.5"` is the fraction 0.075. */
  static percent(percent: string): Rate {
    return new Rate(multiply(parseDecimalOrThrow(percent, 'percentage'), rational(1n, 100n)));
  }

  /** A rate equal to an exact ratio (one third stays one third). */
  static of(ratio: Ratio): Rate {
    return new Rate(ratio[VALUE]);
  }

  /** The explicit conversion from a JavaScript number, naming the scale it is rounded to. */
  static fromFloat(value: number, options: { scale: number; mode?: RoundingMode }): Rate {
    return new Rate(fromFloat(value, options.scale, options.mode ?? 'half_even'));
  }

  /** A zod schema for a rate on the wire (its decimal string). */
  static get schema() {
    return z.string().transform((text, ctx) => {
      try {
        return Rate.parse(text);
      }
      catch {
        ctx.addIssue({ code: 'custom', message: 'Expected a decimal fraction such as "0.075"' });
        return z.NEVER;
      }
    });
  }

  plus(other: Rate): Rate {
    return new Rate(add(this[VALUE], other[VALUE]));
  }

  minus(other: Rate): Rate {
    return new Rate(subtract(this[VALUE], other[VALUE]));
  }

  times(factor: Rate | Ratio): Rate {
    return new Rate(multiply(this[VALUE], factor[VALUE]));
  }

  /** `1 - rate`: the share left after this one. */
  complement(): Rate {
    return new Rate(subtract(ONE, this[VALUE]));
  }

  compare(other: Rate): -1 | 0 | 1 {
    return compare(this[VALUE], other[VALUE]);
  }

  equals(other: Rate): boolean {
    return this.compare(other) === 0;
  }

  isZero(): boolean {
    return this[VALUE].n === 0n;
  }

  round(policy: RoundingPolicy): Rate {
    return new Rate(roundToScale(this[VALUE], policy.scale, policy.mode));
  }

  /** Round only if `point` is the step the policy declares; otherwise keep full precision. */
  roundAt(point: string, policy: RoundingPolicy): Rate {
    return point === policy.point ? this.round(policy) : this;
  }

  /** The exact decimal string of the fraction; refuses a rate with no finite decimal form. */
  toDecimalString(): string {
    return toDecimalString(this[VALUE]);
  }

  toJSON(): string {
    return this.toDecimalString();
  }

  toString(): string {
    return this.toDecimalString();
  }
}

/** Read a weight for allocation: an integer, a Rate or a Ratio, never a fractional number. */
export function weightOf(weight: number | bigint | Rate | Ratio): Rational {
  if (weight instanceof Rate || weight instanceof Ratio) return weight[VALUE];
  if (typeof weight === 'number' && !Number.isSafeInteger(weight)) {
    throw new HuvelaError('invalid_input', { message: `An allocation weight is an integer, a Rate or a Ratio, not ${weight}` });
  }
  return rational(toBigInt(weight, 'An allocation weight'));
}
