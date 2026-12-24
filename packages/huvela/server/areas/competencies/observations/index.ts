/**
 * Operation group `observations` of the `competencies` area, server side (ADR 0120). Re-exported by
 * the area's entry point (`server/areas/competencies/index.ts`).
 *
 * - Observations: `observe` (another area's command: learning, career, mentoring; idempotent on
 *   source and record), `declare` (the person's own), `adoptFromHiring` (recruiting's hand-over,
 *   over the tag mappings saved with `saveTagMapping` and read with `tagMappings`), and the read
 *   `observations` (Data Class `development`). An Observation has no level and never changes the
 *   standing.
 * - Direct assessments: `recordAssessments` with `source: { kind: 'direct' }` (the area's command,
 *   which dispatches here), and `respondToAssessment` for the assessed person.
 * - Reads over the standing: `compare` (a relationship against another Job's profile) and
 *   `teamMatrix` (the manager's current reports × knowledge and skill competencies, coverage per
 *   column, no totals).
 * - Reference People: `setReferencePerson` (the person's own label) and `referencePeople`.
 * - For me: `myCompetencies` (the person's standing, Observations and labels).
 * - Ports: `registerReviewConclusionWatch` (performance), `registerCertificationReader` (learning).
 *
 * Hidden: which source may write what, that only an assessment sets a level, the kind limit and the
 * line-manager check of a direct assessment, how Person-level rows reach the access module through
 * the Person's relationships, coverage counting.
 */
export { ASSESS_CAPABILITY, DIRECT_KINDS, directAssessmentType } from './kinds';
export { OBSERVATION_SOURCES } from './schema';
export type { ObservationSource } from './schema';
export {
  adoptFromHiring, declare, observations, observe, referencePeople, saveTagMapping, setReferencePerson, tagMappings,
} from './observations';
export type {
  ObservationRef, ObservationView, ObserveInput, ObserveResult, ObservedSource, PersonObservationsView, ReferenceLabelView, ReferencePersonView, TagMappingView,
} from './observations';
export { respondToAssessment } from './direct';
export type { AssessmentResponse, DirectAssessmentInput } from './direct';
export { compare, teamMatrix } from './matrix';
export { myCompetencies } from './mine';
export type { MyCompetenciesView } from './mine';
export type { ComparisonEntry, JobComparisonView, MatrixCell, MatrixCertification, MatrixColumn, MatrixRow, TeamMatrixView } from './matrix';
export type { CellState, ColumnCoverage, ComparisonState } from './domain/matrix';
export { observationRecorded } from './events';
export { registerObservations } from './registration';
export * as observationsInputs from './inputs';
