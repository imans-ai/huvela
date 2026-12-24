/**
 * Money: an exact amount in a currency (ADR 0013). Never a JavaScript number; decimal strings at
 * the edge; rounding only through a declared Rounding Policy.
 */
import { z } from 'zod';
import { HuvelaError } from '../../errors';
import { type Currency, currency as currencyOf } from './currency';
import { type Rate, type Ratio, VALUE, weightOf } from './factors';
import {
  type Rational, type RoundingMode, ZERO, add, compare, fromFloat, isInteger, multiply, negate,
  parseDecimalOrThrow, pow10, rational, roundToScale, subtract, toBigInt, toDecimalString,
} from './rational';
import type { RoundingPolicy } from './rounding';

/** Money on the wire: `{ amount: "1234.50", currency: "BRL" }`. */
export interface MoneyJson {
  amount: string;
  currency: string;
}

export class Money {
  readonly currency: Currency;
  readonly [VALUE]: Rational;

  private constructor(currency: Currency, value: Rational) {
    this.currency = currency;
    this[VALUE] = value;
  }

  /** Money from a decimal string and an ISO 4217 code: `Money.parse("1234.50", "BRL")`. */
  static parse(amount: string, currency: string): Money {
    return new Money(currencyOf(currency), parseDecimalOrThrow(amount, 'money'));
  }

  static zero(currency: string): Money {
    return new Money(currencyOf(currency), ZERO);
  }

  /** Money from a count of the currency's minor units: `Money.ofMinor(12345, "BRL")` is 123.45. */
  static ofMinor(units: number | bigint, currency: string): Money {
    const target = currencyOf(currency);
    return new Money(target, rational(toBigInt(units, 'A count of minor units'), pow10(target.exponent)));
  }

  /** The explicit conversion from a JavaScript number, naming the scale it is rounded to. */
  static fromFloat(value: number, currency: string, options: { scale: number; mode?: RoundingMode }): Money {
    return new Money(currencyOf(currency), fromFloat(value, options.scale, options.mode ?? 'half_even'));
  }

  /** The sum of amounts in one currency; zero for an empty list. */
  static sum(amounts: readonly Money[], currency: string): Money {
    return amounts.reduce((total, amount) => total.plus(amount), Money.zero(currency));
  }

  /** A zod schema for money on the wire (`{ amount, currency }`). */
  static get schema() {
    return z.object({ amount: z.string(), currency: z.string() }).transform((wire, ctx) => {
      try {
        return Money.parse(wire.amount, wire.currency);
      }
      catch {
        ctx.addIssue({ code: 'custom', message: 'Expected a decimal amount and a known ISO 4217 currency' });
        return z.NEVER;
      }
    });
  }

  private same(other: Money): Money {
    if (other.currency.code !== this.currency.code) {
      throw new HuvelaError('invalid_input', {
        message: `Cannot combine ${this.currency.code} with ${other.currency.code}`,
        details: { reason: 'currency_mismatch' },
      });
    }
    return other;
  }

  private with(value: Rational): Money {
    return new Money(this.currency, value);
  }

  plus(other: Money): Money {
    return this.with(add(this[VALUE], this.same(other)[VALUE]));
  }

  minus(other: Money): Money {
    return this.with(subtract(this[VALUE], this.same(other)[VALUE]));
  }

  /** Exact product with a Rate or a Ratio; the result keeps full precision until rounded. */
  times(factor: Rate | Ratio): Money {
    return this.with(multiply(this[VALUE], factor[VALUE]));
  }

  negate(): Money {
    return this.with(negate(this[VALUE]));
  }

  compare(other: Money): -1 | 0 | 1 {
    return compare(this[VALUE], this.same(other)[VALUE]);
  }

  equals(other: Money): boolean {
    return other.currency.code === this.currency.code && compare(this[VALUE], other[VALUE]) === 0;
  }

  isZero(): boolean {
    return this[VALUE].n === 0n;
  }

  isNegative(): boolean {
    return this[VALUE].n < 0n;
  }

  isPositive(): boolean {
    return this[VALUE].n > 0n;
  }

  /** Round by the policy's mode to its scale. */
  round(policy: RoundingPolicy): Money {
    return this.with(roundToScale(this[VALUE], policy.scale, policy.mode));
  }

  /** Round only if `point` is the step the policy declares; otherwise keep full precision. */
  roundAt(point: string, policy: RoundingPolicy): Money {
    return point === policy.point ? this.round(policy) : this;
  }

  /**
   * Split into parts proportional to `weights` that add up exactly to this amount, each a whole
   * number of units at `scale` (the currency's minor unit by default). Units left over by the
   * proportional split go to the largest remainders, ties to the earlier part, so no unit is lost.
   * The amount must already be whole at that scale; round it through a policy first.
   */
  allocate(weights: readonly (number | bigint | Rate | Ratio)[], options: { scale?: number } = {}): Money[] {
    const scale = options.scale ?? this.currency.exponent;
    const unit = pow10(scale);
    const totalUnits = multiply(this[VALUE], rational(unit));
    if (!isInteger(totalUnits)) {
      throw new RangeError(`Allocate a whole number of units at scale ${scale}; round ${this.toString()} first`);
    }
    const shares = weights.map(weightOf);
    if (shares.length === 0) throw new HuvelaError('invalid_input', { message: 'Allocate over at least one weight' });
    if (shares.some(share => share.n < 0n)) throw new HuvelaError('invalid_input', { message: 'Allocation weights are not negative' });
    const weightTotal = shares.reduce(add, ZERO);
    if (weightTotal.n === 0n) throw new HuvelaError('invalid_input', { message: 'Allocation weights do not add up to zero' });

    const total = totalUnits.n;
    const magnitude = total < 0n ? -total : total;
    const exact = shares.map(share => multiply(rational(magnitude), multiply(share, rational(weightTotal.d, weightTotal.n))));
    const units = exact.map(part => part.n / part.d);
    let left = magnitude - units.reduce((sum, part) => sum + part, 0n);
    const byRemainder = exact
      .map((part, index) => ({ index, remainder: subtract(part, rational(units[index]!)) }))
      .sort((a, b) => compare(b.remainder, a.remainder) || a.index - b.index);
    for (const { index } of byRemainder) {
      if (left === 0n) break;
      units[index]! += 1n;
      left -= 1n;
    }
    return units.map(part => this.with(rational(total < 0n ? -part : part, unit)));
  }

  /**
   * The exact decimal string, with at least the currency's minor-unit places (`"12.30"` BRL,
   * `"1235"` JPY). Refuses an amount with no finite decimal form: round it first.
   */
  toDecimalString(): string {
    return toDecimalString(this[VALUE], this.currency.exponent);
  }

  toJSON(): MoneyJson {
    return { amount: this.toDecimalString(), currency: this.currency.code };
  }

  toString(): string {
    const value = this[VALUE];
    try {
      return `${this.currency.code} ${toDecimalString(value, this.currency.exponent)}`;
    }
    catch {
      return `${this.currency.code} ${value.n}/${value.d}`;
    }
  }
}
