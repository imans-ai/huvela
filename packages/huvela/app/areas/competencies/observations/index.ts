/**
 * Operation group `observations` of the `competencies` area, client side (ADR 0120): re-exported by
 * the area's client entry (`app/areas/competencies/index.ts`). Never imports `server/`.
 *
 * - `TeamMatrix`: my current reports × knowledge and skill competencies (and Certifications once
 *   learning answers), coverage per column, no totals; a list of each report's gaps as the second
 *   view and on a phone; a cell opens the direct assessment form. Performance's My team › Growth
 *   page may mount it as its "Matrix" tab.
 * - `ObservationList`, `JobComparison`, `MyCompetenciesScreen` (For me), and the forms
 *   `DirectAssessmentForm`, `DeclareObservationForm`, `AssessmentResponseForm`.
 * - Composables: `useTeamMatrix`, `usePersonObservations`, `useMyCompetencies`,
 *   `useJobComparison`; pure helpers `gapsOf`, `coverageAtThreshold`, `sourceIcon`.
 */
export { useJobComparison, useMyCompetencies, usePersonObservations, useTeamMatrix } from './queries';
export { CELL_STATES, OBSERVATION_SOURCES, coverageAtThreshold, gapsOf, sourceIcon } from './model';
export type {
  CellState, ComparisonState, JobComparison as JobComparisonView, MatrixCell, MatrixColumn, MatrixRow, MyCompetencies, Observation, ObservationSource,
  PersonObservations, ReferenceLabel, TeamMatrix as TeamMatrixView,
} from './model';
export { default as AssessmentResponseForm } from './AssessmentResponseForm.vue';
export { default as DeclareObservationForm } from './DeclareObservationForm.vue';
export { default as DirectAssessmentForm } from './DirectAssessmentForm.vue';
export { default as JobComparison } from './JobComparison.vue';
export { default as MyCompetenciesScreen } from './MyCompetenciesScreen.vue';
export { default as ObservationList } from './ObservationList.vue';
export { default as TeamMatrix } from './TeamMatrix.vue';
