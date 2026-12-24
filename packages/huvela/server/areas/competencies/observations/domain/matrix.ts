/**
 * The team matrix and `compare`, pure (ADR 0120).
 *
 * - `cellState`: what one cell of the matrix says about a report and a competency: `met` or
 *   `below` the expected level, `not_assessed`, `not_expected` (assessed, but the report's profile
 *   does not expect it), `incomparable` (the scales cannot be compared) or `hidden` (levels exist
 *   the viewer may not read).
 * - `columnCoverage`: per column, how many reports are assessed, how many meet their expected
 *   level, and how many are at each level or above; the threshold a header names is the most
 *   common expected level of the column. A column count is all there is: no row ever carries a
 *   total, an average or a rank, and nothing here computes a number per person.
 * - `comparisonState`: one competency of `compare`, `met | not_met | not_assessed`, never `met`
 *   without an assessment on a comparable scale.
 */

export type CellState
  = | 'met'
    | 'below'
    | 'not_assessed'
    | 'not_expected'
    | 'incomparable'
    | 'hidden';

export interface CellFacts {
  readonly expectedLevel: number | null;
  readonly assessedLevel: number | null;
  /** Assessed minus expected, `null` without both or across incomparable scales. */
  readonly gap: number | null;
  readonly incomparable: boolean;
  /** The viewer may not read this report's assessed levels. */
  readonly hidden: boolean;
}

export function cellState(facts: CellFacts): CellState {
  if (facts.assessedLevel === null) return facts.hidden ? 'hidden' : 'not_assessed';
  if (facts.incomparable) return 'incomparable';
  if (facts.expectedLevel === null || facts.gap === null) return 'not_expected';
  return facts.gap >= 0 ? 'met' : 'below';
}

export interface ColumnCoverage {
  /** Reports with an assessed level on a comparable scale. */
  readonly assessed: number;
  /** Reports whose profile expects the competency. */
  readonly expected: number;
  /** Reports at or above their expected level. */
  readonly met: number;
  /** `atOrAbove[i]`: reports assessed at level `i + 1` or above. */
  readonly atOrAbove: readonly number[];
  /** The level the header names: the most common expected level (the lower on a tie); `null` when none is expected. */
  readonly threshold: number | null;
}

export function columnCoverage(cells: readonly (CellFacts & { readonly state: CellState })[], levelCount: number): ColumnCoverage {
  const atOrAbove = Array.from({ length: Math.max(levelCount, 0) }, () => 0);
  const expectedCounts = new Map<number, number>();
  let assessed = 0;
  let expected = 0;
  let met = 0;
  for (const cell of cells) {
    if (cell.expectedLevel !== null) {
      expected += 1;
      expectedCounts.set(cell.expectedLevel, (expectedCounts.get(cell.expectedLevel) ?? 0) + 1);
    }
    if (cell.state === 'met') met += 1;
    if (cell.assessedLevel === null || cell.incomparable) continue;
    assessed += 1;
    for (let index = 0; index < atOrAbove.length && index < cell.assessedLevel; index += 1) atOrAbove[index] = (atOrAbove[index] ?? 0) + 1;
  }
  let threshold: number | null = null;
  let most = 0;
  for (const [level, count] of [...expectedCounts].sort((a, b) => a[0] - b[0])) {
    if (count > most) {
      most = count;
      threshold = level;
    }
  }
  return { assessed, expected, met, atOrAbove, threshold };
}

export type ComparisonState
  = | 'met'
    | 'not_met'
    | 'not_assessed';

export function comparisonState(facts: { readonly expectedLevel: number; readonly assessedLevel: number | null; readonly comparable: boolean }): ComparisonState {
  if (facts.assessedLevel === null || !facts.comparable) return 'not_assessed';
  return facts.assessedLevel >= facts.expectedLevel ? 'met' : 'not_met';
}
