/**
 * The minimum that applies to a cell (ADR 0171, ADR 0161 item 4): the largest of the family's (a
 * dated Organization setting the caller reads, such as the survey or the rater-group minimum), the
 * caller's own (a stricter minimum it declares for its own Collections or purposes), and those of
 * the dimensions the cell fixes. Nothing goes below the code floor of 3: a smaller value is raised
 * to it, never honoured.
 */

/** The code floor: no cell is ever shown with fewer than three distinct contributors. */
export const MINIMUM_FLOOR = 3;

/** Where a minimum comes from. Absent or `null` sources do not count. */
export interface MinimumSources {
  /** The family's minimum (surveys, rater groups, equity...), as the Organization set it. */
  readonly family: number;
  /** A higher minimum the caller declares for its own table. It can only raise the family's. */
  readonly caller?: number | null;
  /** The minimums of the dimensions a cell fixes. */
  readonly dimensions?: readonly (number | null | undefined)[];
}

/** The minimum of a cell: the largest of its sources and the code floor. */
export function minimumOf(sources: MinimumSources): number {
  const candidates = [MINIMUM_FLOOR, sources.family, sources.caller ?? MINIMUM_FLOOR, ...(sources.dimensions ?? []).map(value => value ?? MINIMUM_FLOOR)];
  for (const value of candidates) {
    if (!Number.isInteger(value)) throw new TypeError(`A minimum is a whole number, not ${value}`);
  }
  return Math.max(...candidates);
}
