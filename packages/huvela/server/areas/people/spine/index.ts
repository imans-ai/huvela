/**
 * Operation group `spine` of the `people` area, server side (ADR 0162): the Population Spine every
 * Fact Source is joined to, re-exported by the area's entry point.
 *
 * - `populationSpine`: the registration `people` makes once with the `analytics` kernel
 *   (`registerSpine`, from composition). Per relationship and interval: Legal Entity,
 *   Establishment, the unit with the units above it on those dates, kind, Worker Category,
 *   contract type, arrangement, Job, Work Location, `counts_as_headcount`, `tracks_time` and the
 *   succession kind; read through the access module, so only the viewer's population comes back.
 *   It supports "as known at"; it is closed through the previous month end plus the grace period;
 *   its coverage starts at the last Opening State's `historyCompleteSince` and says when history is
 *   truncated.
 * - `spine(ctx, { asOf | period, asKnownAt?, scope?, relationshipIds })`: the same rows, with the
 *   Job, Position, full-time equivalent, the relationship's start and, on the last interval of an
 *   ended relationship, its `ending` (`lastDay`, `chained`, `separationClass`), for the Fact and
 *   Dimension Sources `people` registers over the population the engine gives them.
 * - `allocations(ctx, { asOf | period, asKnownAt?, relationshipIds })`: the Cost Allocation
 *   projection, the share of each Cost Centre by interval.
 * - `spineSettings` / `saveSpineSettings` (`huvela.people.configure`): the workforce-statistics
 *   switch and the grace period.
 * - The pack port `people.separationClass` (`ports.ts`) and the pure rules (`SEPARATION_CLASSES`,
 *   `separationClassOf`).
 *
 * Hidden: the derivation from five Timelines and the applied terminations, now or as believed at an
 * instant; the traits of each Worker Category; the rebuild inside every writing transaction and the
 * data version it raises; chains (a `group_transfer`, `succession` or `conversion` successor means
 * no exit); retained-restricted records (counted only in open-tier Metrics through the row's
 * `restricted` flag, left out while the activity is off) and objections (never counted); unit
 * ancestry by date; deletion with the personnel record at disposal.
 */
export { allocations, populationSpine, spine } from './reads';
export type { AllocationRow, PopulationSpineRow, SpineInput } from './reads';
export { saveSpineSettings, spineSettings } from './settings';
export type { SpineSettings, SpineSettingsView } from './settings';
export { CHAIN_SUCCESSIONS, SEPARATION_CLASSES, separationClassOf } from './domain/spine';
export type { Ending, SeparationClass } from './domain/spine';
export { HISTORY_TRUNCATED, SPINE_CODE, WORKFORCE_STATISTICS } from './keys';
export { registerPeopleSpine } from './registration';
