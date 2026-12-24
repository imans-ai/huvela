/**
 * Server entry point of the `analytics` kernel module (ADR 0160): the registries other modules fill
 * from their composition files, and the one evaluation pipeline that turns a Metric into cells with
 * an Explanation. Nothing else in Huvela writes a GROUP BY over people's facts for display.
 *
 * The module's only public surface (ADR 0010):
 *
 * - Registration, from composition files only: `registerSpine` (once, by `people`),
 *   `registerFactSource`, `registerDimension`, `registerMetric` with its first Metric Definition,
 *   `publishMetricVersion` for each later one (immutable, numbered 1, 2, 3), `registerReleasedCells`
 *   and `registerBoard`. Codes are `<module folder>.<snake_case>`. A column of class `protected`,
 *   `health_clinical`, `whistleblowing_identity`, `disciplinary` or `talent`, a dependant as a
 *   subject, and a Definition whose aggregation, window and additivity disagree are refused.
 * - Queries: `evaluate(ctx, { metric, version?, dimensions, filters, period, granularity, scope,
 *   compare?, asKnownAt? }) → { cells, explanation, compare }`; `evaluateBoard(ctx, { code, on,
 *   scope? })`; `catalogue(ctx, {})` and `definition(ctx, { metric, version? })`;
 *   `checkMetricFixtures(ctx, { on, metrics? })`, which evaluates each Metric's fixture where it
 *   runs (the demo story in CI) and reports the ones that do not match; `dataVersion(ctx, {
 *   sources })`.
 * - In an owner's command that writes facts a source reads: `bumpDataVersion(ctx, { sources })`.
 *
 * A cell has a state (`value | suppressed | unavailable | not_applicable | timeout`), a reason for
 * every state but `value`, a `provisional` flag, and its components only when it has a value; the
 * Explanation carries the Definition and version, formula, sources and their versions, coverage,
 * freshness and the disclosure rule, and `recompute(formula, components)` gives every value back.
 *
 * Hidden: the viewer's population (the spine is read through `access.readAggregate`, so a viewer
 * only ever counts people they may see, on the open tier with their ordinary access); the joins to
 * the spine and their cardinality; time bucketing and reference dates; additivity, with ratios
 * recomputed from summed components; the call to `disclosure` for every cell; coverage and
 * freshness; the 2,000-cell cap and the time limit; the result cache, keyed by the query, the
 * viewer's Access Signature and the data version of every source read.
 *
 * `freeze(ctx, query, { reason })` and `export(ctx, query)` evaluate and store immutable Results;
 * `openResult(ctx, id)` rechecks full coverage, and `queryLog(ctx, filter)` reads decision metadata.
 */
export {
  ADDITIVITIES, AGGREGATIONS, COLUMN_ROLES, COLUMN_TYPES, GRAINS, MEASURE_KINDS, OPEN_TIER_CLASSES, REFUSED_CLASSES, RESTRICTED_BEHAVIOURS, SOURCE_SUBJECTS, TIERS, UNITS, WINDOWS,
} from './domain/definition';
export type {
  Additivity, Aggregation, ColumnRole, ColumnType, FixtureQuery, Grain, Measure, MeasureKind, MetricDefinition, MetricFixture, RestrictedBehaviour, SourceColumn, SourceSubject, Tier, Unit,
  Window,
} from './domain/definition';
export { CELL_REASONS, CELL_STATES, recompute } from './domain/explanation';
export type {
  CellComponents, CellReason, CellState, DimensionExplanation, Exclusion, Explanation, Formula, MeasureExplanation, SourceExplanation, StandardScope,
} from './domain/explanation';
export type { DimensionInterval } from './domain/join';
export { GRANULARITIES, comparedPeriod } from './domain/periods';
export type { Comparison, Granularity, Period } from './domain/periods';
export { CELL_CAP } from './domain/pipeline';
export type { FactRow } from './domain/pipeline';
export {
  TILE_DISPLAYS, publishMetricVersion, registerBoard, registerDimension, registerFactSource, registerMetric, registerReleasedCells, registerSpine,
} from './registry';
export type {
  BoardRegistration, DimensionRegistration, FactSourceRegistration, MetricRegistration, MetricTileDefinition, ReleasedCell, ReleasedCellsRegistration, ReleasedCellsView,
  ReleasedTileDefinition, SourceCoverage, SpineRegistration, SpineRow, TileDefinition, TileDisplay,
} from './registry';
export { ANALYTICS_CAPABILITY, MAX_DIMENSIONS, MAX_FILTERS, TIME_LIMIT_SECONDS, evaluate, evaluationShape } from './evaluate';
export type { EvaluateQuery, Evaluation, MetricCell } from './evaluate';
export { evaluateBoard, tilePeriod } from './boards';
export type { BoardResult, TileResult } from './boards';
export { catalogue, checkMetricFixtures, definition } from './catalogue';
export type { DefinitionView, FixtureCheck, ReleasedCellsEntry, VersionView } from './catalogue';
export { bumpDataVersion, dataVersion } from './versions';
export { accessSignature } from './evaluate';
export { type AnalyticsResult, analyticsResultKind, evaluateScheduled, exportAnalytics as export, freeze, openResult } from './results';
export { queryLog, queryLogPage, queryLogPageInput } from './query-log';
export { captureWorkforceBaseline, discoverWorkforceBaseline, workforceBaselineWork } from './baseline';
export { expireAnalytics } from './retention';
export { captureCompositionRelease, compositionRelease, compositionReleaseKind, compositionReleaseWork, discoverCompositionRelease, diversityReleases, diversitySelection, registerCompositionReleasePort } from './composition-releases';
export type { CompositionRelease, CompositionReleaseInput } from './composition-releases';
export { freezeOfficialFigure, officialFigure, officialFigures, registerOfficialFigure } from './official-figures';
export type { FigureMemory, FigureScope, OfficialFigure, OfficialFigureRegistration } from './official-figures';
export { project, registerProjectionOverlay } from './projections';
export type { Projection, ProjectionCell, ProjectionMethod, ProjectionOverlayRegistration, ProjectionSeries } from './projections';
