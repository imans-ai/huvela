/**
 * Exact rational arithmetic on bigints: the representation hidden behind Money, Rate and Ratio
 * (ADR 0013). Internal to the `quantities` module; never exported from its entry point, so a
 * vetted decimal library can replace it later without changing a caller.
 */
import { HuvelaError } from '../../errors';

/** `n / d`, always normalised: `d > 0` and `gcd(|n|, d) = 1`. */
export interface Rational {
  readonly n: bigint;
  readonly d: bigint;
}

export const ROUNDING_MODES = ['half_up', 'half_down', 'half_even', 'up', 'down', 'ceiling', 'floor'] as const;

/**
 * How a value is rounded. `half_*` decide only ties; `up` and `down` are away from and toward zero
 * (`down` is truncation); `ceiling` and `floor` are toward positive and negative infinity.
 */
export type RoundingMode = (typeof ROUNDING_MODES)[number];

const abs = (value: bigint) => (value < 0n ? -value : value);

function gcd(a: bigint, b: bigint): bigint {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

export function rational(n: bigint, d: bigint = 1n): Rational {
  if (d === 0n) throw new RangeError('Division by zero');
  const sign = d < 0n ? -1n : 1n;
  const divisor = gcd(n, d) || 1n;
  return { n: (sign * n) / divisor, d: (sign * d) / divisor };
}

export const ZERO = rational(0n);
export const ONE = rational(1n);

export const add = (a: Rational, b: Rational) => rational(a.n * b.d + b.n * a.d, a.d * b.d);
export const subtract = (a: Rational, b: Rational) => rational(a.n * b.d - b.n * a.d, a.d * b.d);
export const multiply = (a: Rational, b: Rational) => rational(a.n * b.n, a.d * b.d);
export const divide = (a: Rational, b: Rational) => rational(a.n * b.d, a.d * b.n);
export const negate = (a: Rational) => rational(-a.n, a.d);

export function compare(a: Rational, b: Rational): -1 | 0 | 1 {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left < right ? -1 : left > right ? 1 : 0;
}

export const sign = (a: Rational) => compare(a, ZERO);
export const isInteger = (a: Rational) => a.d === 1n;

export const pow10 = (exponent: number) => 10n ** BigInt(exponent);

function assertScale(scale: number): void {
  if (!Number.isSafeInteger(scale) || scale < 0 || scale > 30) throw new RangeError(`A scale is an integer from 0 to 30, not ${scale}`);
}

const DECIMAL = /^([+-])?(\d+)(?:\.(\d+))?$/;

/** A plain decimal string (`"-12.340"`) as an exact rational, or `null` when it is not one. */
export function parseDecimal(text: string): Rational | null {
  const match = DECIMAL.exec(text);
  if (!match) return null;
  const [, signPart, whole, fraction = ''] = match;
  const value = rational(BigInt(whole! + fraction), pow10(fraction.length));
  return signPart === '-' ? negate(value) : value;
}

/** Parse a decimal string or throw `invalid_input`; `what` names the expected quantity. */
export function parseDecimalOrThrow(text: unknown, what: string): Rational {
  const value = typeof text === 'string' ? parseDecimal(text) : null;
  if (value === null) {
    throw new HuvelaError('invalid_input', { message: `Expected a decimal string for ${what}`, details: { expected: what } });
  }
  return value;
}

/** The fewest decimal places that hold `a` exactly, or `null` when its expansion never ends. */
export function decimalPlaces(a: Rational): number | null {
  let d = a.d;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos++;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives++;
  }
  return d === 1n ? Math.max(twos, fives) : null;
}

/**
 * `a` as a decimal string with at least `minScale` places. Exact or nothing: a value with no
 * finite decimal expansion (one third) must be rounded through a policy first.
 */
export function toDecimalString(a: Rational, minScale = 0): string {
  const places = decimalPlaces(a);
  if (places === null) throw new RangeError('This value has no exact decimal form; round it through a rounding policy first');
  const scale = Math.max(places, minScale);
  const scaled = (a.n * pow10(scale)) / a.d;
  const digits = abs(scaled).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale);
  return `${scaled < 0n ? '-' : ''}${whole}${scale > 0 ? `.${fraction}` : ''}`;
}

/** `a` rounded to `scale` decimal places by `mode`. */
export function roundToScale(a: Rational, scale: number, mode: RoundingMode): Rational {
  assertScale(scale);
  const unit = pow10(scale);
  const numerator = a.n * unit;
  const quotient = numerator / a.d;
  const remainder = numerator - quotient * a.d;
  if (remainder === 0n) return rational(quotient, unit);
  const away = quotient + (numerator < 0n ? -1n : 1n);
  const twice = abs(remainder) * 2n;
  const result = ((): bigint => {
    switch (mode) {
      case 'down': return quotient;
      case 'up': return away;
      case 'floor': return numerator < 0n ? away : quotient;
      case 'ceiling': return numerator > 0n ? away : quotient;
      case 'half_up': return twice >= a.d ? away : quotient;
      case 'half_down': return twice > a.d ? away : quotient;
      case 'half_even': return twice > a.d || (twice === a.d && quotient % 2n !== 0n) ? away : quotient;
      default: throw new RangeError(`Unknown rounding mode: ${String(mode)}`);
    }
  })();
  return rational(result, unit);
}

const FLOAT_TEXT = /^(-)?(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;

/**
 * The explicit, scale-naming way out of a JavaScript number: the number's shortest decimal
 * representation (what a person typed, `0.1` rather than its binary neighbour), rounded to
 * `scale` places by `mode`.
 */
export function fromFloat(value: number, scale: number, mode: RoundingMode): Rational {
  if (!Number.isFinite(value)) throw new RangeError(`Not a finite number: ${value}`);
  const match = FLOAT_TEXT.exec(String(value));
  if (!match) throw new RangeError(`Cannot read ${value} as a decimal`);
  const [, minus, whole, fraction = '', exponentText = '0'] = match;
  const exponent = Number(exponentText) - fraction.length;
  const digits = BigInt(whole! + fraction);
  const magnitude = exponent >= 0 ? rational(digits * pow10(exponent)) : rational(digits, pow10(-exponent));
  return roundToScale(minus ? negate(magnitude) : magnitude, scale, mode);
}

/** An integer from a number or bigint, refusing anything fractional or unsafe. */
export function toBigInt(value: number | bigint, what: string): bigint {
  if (typeof value === 'bigint') return value;
  if (!Number.isSafeInteger(value)) throw new RangeError(`${what} must be a safe integer, not ${value}`);
  return BigInt(value);
}
