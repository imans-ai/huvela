/**
 * Operation group `results` of the `climate` area, server side (ADR 0130), re-exported by the
 * area's entry point.
 *
 * - Reads: `roundResults(ctx, { roundId, view? })` (heatmap rows, comparison, items, signals,
 *   stages), `seriesTrend(ctx, { seriesId })`, `teamResults(ctx, {})` (the manager lens),
 *   `releasedThemes(ctx, { roundId })` (what other areas cite), `mySharedResults(ctx, {})` (For me).
 * - Commands: `advanceSharing(ctx, { roundId, stage })` (`If-Match`: the sharing version),
 *   `exportResults(ctx, { roundId })` (a CSV within what the holder may read, audited).
 * - Drop Signals are computed when a Release is stored (from `climate.round.released.v1`) and told
 *   as each stage opens their cells; notifications `climate.drop_signal`, `climate.drop_signal_team`,
 *   `climate.results_shared`, `climate.share_date_missed`; due work `climate.shareDateCheck`.
 * - Reference Access Profile `climate.results_reader`.
 *
 * Hidden: the Release and its views; who may read which cell today (Grant scopes through
 * `access.scopesOf`, today's headship, the stages); the delta rule and Theme comparison over common
 * items; matching groups by composition; the Drop Signal thresholds and their recipients.
 */
export { advanceSharing } from './sharing';
export { comparisonRounds, type ComparisonRoundView } from './comparison';
export type { AdvanceSharingInput, Sharing, SharingSaved, StageEntry } from './sharing';
export { exportResults } from './export';
export type { ResultsFile } from './export';
export { mySharedResults, releasedThemes, roundResults, seriesTrend, teamResults } from './reads';
export type {
  ReleasedThemesView, ResultsViewEntry, RoundResultsView, SeriesTrendView, SharedReportingGroup, SharedResultView, TeamRoundView, TrendLine, TrendPoint,
} from './reads';
export type { Comparison, DropSignalView, GroupLabel, ItemResultView, MetricView, ResultRowView, ThemeRef } from './views';
export { SHARING_STAGES } from './domain/compare';
export type { Delta, SharingStage } from './domain/compare';
export { CLIMATE_RESULTS_TEAM, RESULTS_READER_PROFILE, dropSignalTeamType, dropSignalType, resultsSharedType, shareDateCheckWork, shareDateMissedType } from './kinds';
export { registerResults } from './registration';
export * as resultsInputs from './inputs';
