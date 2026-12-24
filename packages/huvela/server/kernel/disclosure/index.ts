/**
 * Server entry point of the `disclosure` kernel module: every suppression rule in Huvela (ADR 0063,
 * ADR 0130's joint rule, ADR 0161's options, ADR 0171). The questionnaire engine, the questionnaire
 * Release, `people.protectedAggregate`, compensation's equity and cost aggregates and `analytics`
 * call it; none of them suppresses anything itself.
 *
 * The module's only public surface (ADR 0010). It is a pure kernel module: no state, no tables, no
 * context; it imports nothing but the other pure kernel modules, so domain code anywhere may call
 * it. It does not hold Collections, buffers, Release Plans or admissions (those stay in
 * `questionnaire`), and there is no cross-area disclosure ledger.
 *
 * **Minimums.** `minimumOf({ family, caller?, dimensions? })` is the largest of the family's
 * (a dated Organization setting the caller reads), the caller's and the dimensions', never below
 * `MINIMUM_FLOOR` (3).
 *
 * **A sealed table released once: the joint rule.** `decideTable(table)` takes
 *
 * ```ts
 * {
 *   minimum: { family: 5, caller: 10 },                     // MinimumSources
 *   dimensions: [{ code: 'unit_top' }, { code: 'reporting_group', minimum: 7 }],
 *   views?: [{ key: 'by_unit', groupBy: ['unit_top'] }],    // rule 7; the total is implicit
 *   cells: [{ key, fixed: { unit_top: 'u1' }, members: ['r1', 'r2'] | 2, admitted?: 6, minimum? }],
 *   items?: [{ key: 'workload', bands: { r1: 'favourable', r2: 'neutral' } }],
 *   detailMinimum?: 10,                                    // run (d): band-only below it
 *   dominance?: { contributions: { p1: 5200, p2: 4100 } }, // ADR 0161, off unless given
 *   membershipChange?: { previous: { [cellKey]: ['p1', 'p2'] } },
 * }
 * ```
 *
 * and returns `{ algorithm, outcome: 'released' | 'insufficient', cells: { [key]: decision },
 * items: { [item]: { [key]: decision } }, views: { [view]: outcome }, minimums }`, where a
 * decision is `{ decision: 'shown' | 'hidden' | 'band_only', reason }` (`band_only` only per item,
 * when `detailMinimum` is given). A hidden total makes the outcome `insufficient` and hides
 * everything. `candidateCells({ views, rows, expected? })` builds the cells of a plan from rows
 * (`{ id, group }`) and the admitted groups; `cellKey(fixed)` is the key it gives each cell. The
 * order of runs, set differences, complementary suppression, the fixed point, the exactness check
 * and tie-breaks are inside (`domain/joint.ts` states the rule).
 *
 * **Any cell asked at any time: the lattice.** `suppressionLattice(atoms, dimensions, minimum)`
 * decides every cell of the lattice of a table of counts at once (primary and complementary
 * suppression), for results that are queried rather than released (identified and `rater_group`
 * Collections, through `aggregateCollection`); `belowMinimum(count, minimum)` is its primary
 * test for a single count.
 *
 * **Between releases.** `revealsSmallChange(previous, current, minimum)` is true when two
 * populations differ by at least one and fewer than `minimum` contributors (a new run or Round is
 * then refused); `membershipDifference` counts the difference.
 *
 * ```ts
 * const result = decideTable({ minimum: { family: 5 }, dimensions, views, cells: candidateCells({ views, rows, expected }) });
 * if (result.outcome === 'insufficient') return releaseNothing();
 * ```
 *
 * All of it is preliminary suppression, not a proof: a statistical review of the joint rule
 * by a specialist gates any Release beyond the total and the hierarchy.
 */
export { type CellSource, type DisclosureRow, type ExpectedGroup, candidateCells } from './domain/cells';
export { type AggregateFamily, type AggregateReason, type Contribution, MEMBERSHIP_CHANGE_BOUND, aggregateDecisions } from './domain/aggregate';
export {
  JOINT_RULE_VERSION, cellKey, decideTable,
} from './domain/joint';
export type {
  BandOnlyReason, CandidateCell, CellDecision, DisclosureDimension, DisclosureItem, DisclosureResult, DisclosureTable, DisclosureView, HiddenReason,
  Members, Outcome,
} from './domain/joint';
export { ANY, belowMinimum, suppressionLattice } from './domain/lattice';
export type { Atom, Coordinate, SuppressionLattice } from './domain/lattice';
export { membershipDifference, revealsSmallChange } from './domain/membership';
export { MINIMUM_FLOOR, type MinimumSources, minimumOf } from './domain/minimum';
