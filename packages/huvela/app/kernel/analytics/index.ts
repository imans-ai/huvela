/**
 * Client entry point of the `analytics` kernel module: the components every board and page that
 * shows a Metric uses. Never imports `server/` (ADR 0010); the shapes in `./types` mirror what the
 * server's `evaluate` and `evaluateBoard` return, and the page that serves them (an `insights`
 * route) types its response with them.
 *
 * - `MetricTile`: the one generic tile a registered Board renders with: a number, a trend or bars
 *   (through `ChartFrame`, with its table twin) or rows; every cell opens the Explanation.
 * - `ExplanationDrawer`: the Explanation of a cell (formula, components of a value, period, scope
 *   within the viewer's access, sources and versions, coverage, freshness, disclosure rule) with a
 *   link to the catalogue.
 * - `SuppressedCell`: a cell without a value, a dash and its reason, never a zero.
 * - `ScopePicker`: a Standard Scope (`v-model`), over the choices the page passes.
 * - `PeriodPicker`: whole months and a granularity (`v-model`).
 * - Pure helpers: `totalsOf`, `latestTotal`, `formatValue`, `reasonKey`, `trendOf`, `monthsPeriod`,
 *   `lastMonths`, `monthOf`.
 */
export { default as ExplanationDrawer } from './ExplanationDrawer.vue';
export { default as MetricTile } from './MetricTile.vue';
export { default as PeriodPicker } from './PeriodPicker.vue';
export { default as ProjectionTile } from './ProjectionTile.vue';
export { default as ScopePicker } from './ScopePicker.vue';
export { default as QueryLogScreen } from './QueryLogScreen.vue';
export { default as SuppressedCell } from './SuppressedCell.vue';
export { formatValue, lastMonths, latestTotal, monthOf, monthsPeriod, reasonKey, totalsOf, trendOf } from './cells';
export { CELL_REASONS, CELL_STATES, GRANULARITIES } from './types';
export type {
  Aggregation, BoardResult, CellComponents, CellReason, CellState, Evaluation, Explanation, Granularity, MeasureExplanation, MetricCell, Period, PeriodChoice, Projection, ReleasedCell,
  ScopeOption, StandardScope, TileDisplay, TileResult, Unit,
} from './types';
