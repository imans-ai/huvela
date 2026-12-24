/**
 * Exact fractions for the review score (ADR 0013: no plain floats for exact values): BigInt
 * numerator over a positive denominator, always reduced. Pure and internal to the score.
 */
export interface Fraction {
  readonly n: bigint;
  readonly d: bigint;
}

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x === 0n ? 1n : x;
};

export function fraction(n: bigint | number, d: bigint | number = 1n): Fraction {
  let numerator = BigInt(n);
  let denominator = BigInt(d);
  if (denominator === 0n) throw new RangeError('A fraction has a denominator other than zero');
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const divisor = gcd(numerator, denominator);
  return { n: numerator / divisor, d: denominator / divisor };
}

export const ZERO = fraction(0);

export const add = (a: Fraction, b: Fraction): Fraction => fraction(a.n * b.d + b.n * a.d, a.d * b.d);
export const multiply = (a: Fraction, b: Fraction): Fraction => fraction(a.n * b.n, a.d * b.d);
export const divide = (a: Fraction, b: Fraction): Fraction => fraction(a.n * b.d, a.d * b.n);
export const compare = (a: Fraction, b: Fraction): number => {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left < right ? -1 : left > right ? 1 : 0;
};

/** `n/d` text, as an Explanation stores an input. */
export const fractionText = (value: Fraction): string => `${value.n}/${value.d}`;

export function parseFraction(text: string): Fraction {
  const match = /^(-?\d+)\/(\d+)$/.exec(text);
  if (!match) throw new RangeError(`Not a fraction: ${text}`);
  return fraction(BigInt(match[1]!), BigInt(match[2]!));
}

/** Convert the decimal representation of a finite port value to an exact fraction. */
export function decimalFraction(value: number): Fraction {
  const [mantissa, exponent] = value.toString().split('e');
  const [whole, decimals = ''] = mantissa!.split('.');
  const digits = BigInt(`${whole}${decimals}`);
  const places = decimals.length - Number(exponent ?? 0);
  return places >= 0 ? fraction(digits, 10n ** BigInt(places)) : fraction(digits * 10n ** BigInt(-places));
}

/** The weighted mean of values, or `null` when the weights add up to zero. */
export function weightedMean(entries: readonly { readonly value: Fraction; readonly weight: Fraction }[]): Fraction | null {
  let total = ZERO;
  let sum = ZERO;
  for (const entry of entries) {
    total = add(total, entry.weight);
    sum = add(sum, multiply(entry.value, entry.weight));
  }
  return total.n === 0n ? null : divide(sum, total);
}

/** A fraction from 0 to 1 as a value from 0 to 100 with two decimals, rounded half up once. */
export function percentText(value: Fraction): string {
  const scaled = value.n * 10000n;
  let hundredths = scaled / value.d;
  const remainder = scaled % value.d;
  if (remainder * 2n >= value.d) hundredths += 1n;
  const whole = hundredths / 100n;
  const decimals = (hundredths % 100n).toString().padStart(2, '0');
  return `${whole}.${decimals}`;
}
