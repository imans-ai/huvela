/**
 * Values to bins with fixed thresholds, for the sequential palette of a heat grid (`--chart-seq-1`
 * to `--chart-seq-5`). Pure: no Vue, no Nuxt.
 *
 * Thresholds are fixed by the caller, never derived from the data, so the same value always lands
 * in the same bin and two grids read alike. `n` ascending thresholds make `n + 1` bins (at most
 * five): a value below the first threshold is in bin 1, a value equal to a threshold is in the bin
 * that threshold opens.
 */
import { SEQUENTIAL_TOKENS } from './chart-tokens';

/** The most bins the sequential palette has. */
export const MAX_BINS = SEQUENTIAL_TOKENS.length;

/** Ascending thresholds: each opens the next bin. */
export interface Bins {
  readonly thresholds: readonly number[];
}

/** One bin with its bounds: `from` inclusive, `to` exclusive; `null` is open-ended. */
export interface BinRange {
  readonly bin: number;
  readonly from: number | null;
  readonly to: number | null;
}

/** Checks and freezes thresholds: finite, strictly ascending, at most four. */
export function defineBins(thresholds: readonly number[]): Bins {
  if (thresholds.length === 0 || thresholds.length >= MAX_BINS) {
    throw new RangeError(`Bins take between 1 and ${MAX_BINS - 1} thresholds, not ${thresholds.length}`);
  }
  thresholds.forEach((value, index) => {
    if (!Number.isFinite(value)) throw new RangeError(`Threshold ${value} is not a finite number`);
    const previous = thresholds[index - 1];
    if (previous !== undefined && value <= previous) throw new RangeError('Thresholds must be strictly ascending');
  });
  return Object.freeze({ thresholds: Object.freeze([...thresholds]) });
}

/** The 1-based bin of a value; `null` when there is no number to place. */
export function binOf(value: number | null | undefined, bins: Bins): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  let bin = 1;
  for (const threshold of bins.thresholds) {
    if (value >= threshold) bin += 1;
  }
  return bin;
}

/** The bins, lowest first, with their bounds (for a legend). */
export function binRanges(bins: Bins): BinRange[] {
  const { thresholds } = bins;
  return Array.from({ length: thresholds.length + 1 }, (_, index) => ({
    bin: index + 1,
    from: index === 0 ? null : thresholds[index - 1] ?? null,
    to: thresholds[index] ?? null,
  }));
}

/**
 * The sequential token of a bin. Fewer than five bins spread over the palette so the lightest and
 * the darkest are always used (three bins take 1, 3 and 5).
 */
export function binToken(bin: number, count: number = MAX_BINS): string {
  const bins = Math.min(Math.max(Math.trunc(count), 1), MAX_BINS);
  const clamped = Math.min(Math.max(Math.trunc(bin), 1), bins);
  const step = bins === 1 ? 0 : Math.round(((clamped - 1) * (MAX_BINS - 1)) / (bins - 1));
  return SEQUENTIAL_TOKENS[step] ?? SEQUENTIAL_TOKENS[0];
}
