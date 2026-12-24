/**
 * The geometry of a range bar: where the midpoint, the step ticks and the subject's value sit
 * between a minimum and a maximum, as percentages of the bar's length. Pure: no Vue, no Nuxt.
 *
 * Positions are derived on every render from the numbers, never stored. A value outside the range
 * is drawn at the end it passed, and `position` says which, so the label can say it in words.
 */

export interface RangeInput {
  readonly min: number;
  readonly mid: number;
  readonly max: number;
  /** Values of the steps inside the range; those outside it are not drawn. */
  readonly steps?: readonly number[];
  /** The subject's value; `null` when there is none to place. */
  readonly value: number | null;
}

/** Where the value falls against the range. */
export type RangePosition = 'below' | 'within' | 'above';

export interface RangeGeometry {
  /** The midpoint, in percent of the bar (the minimum is at 0, the maximum at 100). */
  readonly mid: number;
  /** The step ticks inside the range, ascending, in percent. */
  readonly steps: readonly number[];
  /** The value's dot, clamped to the bar; `null` when there is no value. */
  readonly value: number | null;
  readonly position: RangePosition | null;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Checks the range (finite, `min ≤ mid ≤ max`) and places its marks. */
export function rangeGeometry(input: RangeInput): RangeGeometry {
  const { min, mid, max } = input;
  if (![min, mid, max].every(Number.isFinite)) throw new RangeError('A range needs finite minimum, midpoint and maximum');
  if (min > mid || mid > max) throw new RangeError('A range needs minimum ≤ midpoint ≤ maximum');
  const span = max - min;
  const at = (value: number) => (span === 0 ? 50 : round(((value - min) / span) * 100));
  const steps = [...new Set((input.steps ?? []).filter(step => Number.isFinite(step) && step >= min && step <= max))]
    .sort((a, b) => a - b)
    .map(at);
  const value = input.value;
  if (value === null || !Number.isFinite(value)) return { mid: at(mid), steps, value: null, position: null };
  const position: RangePosition = value < min ? 'below' : value > max ? 'above' : 'within';
  const placed = position === 'below' ? 0 : position === 'above' ? 100 : at(value);
  return { mid: at(mid), steps, value: placed, position };
}
