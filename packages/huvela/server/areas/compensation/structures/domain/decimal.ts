/**
 * Exact decimal arithmetic on the decimal strings ranges are stored as (`"4250.00"`): parse to a
 * scaled bigint, add, multiply, divide with a declared number of places, compare. Pure; the
 * quantities kernel's Money has no division, which compa-ratio and Range Position need.
 */
const SCALE = 12;
const FACTOR = 10n ** BigInt(SCALE);
const DECIMAL = /^-?\d+(\.\d+)?$/;

/** A decimal as an integer of 10⁻¹² units. */
export type Scaled = bigint;

/** Whether a string is a plain decimal (`"12"`, `"-3.5"`). */
export const isDecimal = (value: string): boolean => DECIMAL.test(value.trim());

/** Parses a decimal string; refuses anything else with a `RangeError`. */
export function parse(value: string): Scaled {
  const text = value.trim();
  if (!DECIMAL.test(text)) throw new RangeError(`Not a decimal: "${value}"`);
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
  if (fraction.length > SCALE) throw new RangeError(`More than ${SCALE} places: "${value}"`);
  const units = BigInt(whole) * FACTOR + BigInt(fraction.padEnd(SCALE, '0') || '0');
  return negative ? -units : units;
}

/** Rounds half away from zero to `places`, as a decimal string with exactly that many places. */
export function format(value: Scaled, places: number): string {
  const step = 10n ** BigInt(SCALE - places);
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  const rounded = (magnitude + step / 2n) / step;
  const text = rounded.toString().padStart(places + 1, '0');
  const body = places === 0 ? text : `${text.slice(0, -places)}.${text.slice(-places)}`;
  return negative && rounded !== 0n ? `-${body}` : body;
}

export const plus = (a: Scaled, b: Scaled): Scaled => a + b;
export const minus = (a: Scaled, b: Scaled): Scaled => a - b;
export const times = (a: Scaled, b: Scaled): Scaled => (a * b) / FACTOR;

/** `a ÷ b`, or `null` when `b` is zero. */
export function divide(a: Scaled, b: Scaled): Scaled | null {
  if (b === 0n) return null;
  return (a * FACTOR) / b;
}

export const compare = (a: Scaled, b: Scaled): -1 | 0 | 1 => (a < b ? -1 : a > b ? 1 : 0);

/** One plus a percentage given as a decimal string (`"4.5"` → 1.045). */
export const upliftFactor = (percent: string): Scaled => FACTOR + parse(percent) / 100n;

export const ONE: Scaled = FACTOR;
export const ZERO: Scaled = 0n;
