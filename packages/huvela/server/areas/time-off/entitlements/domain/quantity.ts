/**
 * Exact quantities of time off: a decimal with at most four places, stored and sent as text
 * (`"22"`, `"0.5"`, `"7.5"`), never a JavaScript float. Days and hours are both quantities; the unit
 * travels beside the value and is never converted implicitly (ADR 0013).
 *
 * Arithmetic runs on bigints scaled by 10 000, so a balance of many entries never drifts.
 */
import { HuvelaError } from '../../../../kernel/errors';

const SCALE = 10_000n;
const PLACES = 4;
const PATTERN = /^-?\d{1,9}(?:\.\d{1,4})?$/;

/** A quantity's wire form: an exact decimal string. */
export type Quantity = string & { readonly __quantity: true };

function scaled(value: Quantity | string): bigint {
  if (!PATTERN.test(value)) throw new HuvelaError('invalid_input', { message: `Not a quantity: ${value}` });
  const negative = value.startsWith('-');
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  const units = BigInt(whole ?? '0') * SCALE + BigInt(fraction.padEnd(PLACES, '0'));
  return negative ? -units : units;
}

function fromScaled(units: bigint): Quantity {
  const negative = units < 0n;
  const absolute = negative ? -units : units;
  const whole = absolute / SCALE;
  const fraction = (absolute % SCALE).toString().padStart(PLACES, '0').replace(/0+$/, '');
  const text = fraction.length > 0 ? `${whole}.${fraction}` : `${whole}`;
  return (negative && absolute !== 0n ? `-${text}` : text) as Quantity;
}

export const Quantity = {
  /** Reads a decimal string; refuses anything else with `invalid_input`. */
  parse(value: string): Quantity {
    return fromScaled(scaled(value.trim()));
  },
  is(value: unknown): value is Quantity {
    return typeof value === 'string' && PATTERN.test(value);
  },
  of(whole: number): Quantity {
    if (!Number.isSafeInteger(whole)) throw new RangeError(`A whole quantity, not ${whole}`);
    return fromScaled(BigInt(whole) * SCALE);
  },
  zero: '0' as Quantity,
  half: '0.5' as Quantity,
  plus(a: Quantity, b: Quantity): Quantity {
    return fromScaled(scaled(a) + scaled(b));
  },
  minus(a: Quantity, b: Quantity): Quantity {
    return fromScaled(scaled(a) - scaled(b));
  },
  negate(a: Quantity): Quantity {
    return fromScaled(-scaled(a));
  },
  sum(values: readonly Quantity[]): Quantity {
    return fromScaled(values.reduce((total, value) => total + scaled(value), 0n));
  },
  min(a: Quantity, b: Quantity): Quantity {
    return scaled(a) <= scaled(b) ? a : b;
  },
  max(a: Quantity, b: Quantity): Quantity {
    return scaled(a) >= scaled(b) ? a : b;
  },
  compare(a: Quantity, b: Quantity): -1 | 0 | 1 {
    const left = scaled(a);
    const right = scaled(b);
    return left < right ? -1 : left > right ? 1 : 0;
  },
  isZero: (a: Quantity) => scaled(a) === 0n,
  isNegative: (a: Quantity) => scaled(a) < 0n,
  isPositive: (a: Quantity) => scaled(a) > 0n,
  /** `a × numerator ÷ denominator`, rounded to the given step (`"1"`, `"0.5"`, `"0.01"`) by the mode. */
  scale(a: Quantity, numerator: number, denominator: number, step: Quantity, mode: Rounding): Quantity {
    if (denominator <= 0 || !Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) throw new RangeError('A proportion of whole numbers');
    const exact = scaled(a) * BigInt(numerator);
    return roundTo(exact, BigInt(denominator), scaled(step), mode);
  },
  /** `a × rate` where the rate is a decimal string (`"0.1207"`), rounded to the step. */
  times(a: Quantity, rate: string, step: Quantity, mode: Rounding): Quantity {
    return roundTo(scaled(a) * scaled(rate), SCALE, scaled(step), mode);
  },
  /** `a ÷ b`, rounded to the step; `b` must be positive. */
  ratio(a: Quantity, b: Quantity, step: Quantity, mode: Rounding): Quantity {
    const divisor = scaled(b);
    if (divisor <= 0n) throw new RangeError('A ratio needs a positive divisor');
    return roundTo(scaled(a) * SCALE, divisor, scaled(step), mode);
  },
  /** Rounds to the step. */
  round(a: Quantity, step: Quantity, mode: Rounding): Quantity {
    return roundTo(scaled(a), 1n, scaled(step), mode);
  },
};

/** How a computed quantity is rounded to its step. */
export const ROUNDINGS = ['nearest', 'up', 'down'] as const;
export type Rounding = (typeof ROUNDINGS)[number];

/** `numerator / denominator` (in scaled units) rounded to a multiple of `step` (scaled). */
function roundTo(numerator: bigint, denominator: bigint, step: bigint, mode: Rounding): Quantity {
  if (step <= 0n) throw new RangeError('A rounding step is positive');
  const divisor = denominator * step;
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  let steps = absolute / divisor;
  const remainder = absolute % divisor;
  if (remainder !== 0n) {
    if (mode === 'up' && !negative) steps += 1n;
    else if (mode === 'down' && negative) steps += 1n;
    else if (mode === 'nearest' && remainder * 2n >= divisor) steps += 1n;
  }
  const units = steps * step;
  return fromScaled(negative ? -units : units);
}
