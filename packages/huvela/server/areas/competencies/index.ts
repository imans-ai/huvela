/**
 * Server entry point of the `competencies` area (ADR 0103): the competency
 * library, Proficiency Scales, effective-dated profile rows and Competency Assessments. It sits
 * above `org` and `people` and below `performance`, learning and career; it never imports
 * `performance` (lint).
 *
 * The module's only public surface (ADR 0010).
 *
 * - Library: `saveCompetency` (a new version on every edit), `retireCompetency`; reads `library`,
 *   `competencyDetail`, `catalogue` (for recruiting and
 *   learning).
 * - Scales: `publishScale` (the next version of a family, declared comparable with the previous one
 *   or not); reads `scales`, `scaleVersion`, `comparableScales`.
 * - Profiles: `saveProfileRows` (a Timeline write of one scope's expected levels from a date); reads
 *   `profiles`, `profileOf`, `resolveProfile` (a relationship on a date: the union of matching scopes,
 *   the most specific level winning, each row's source), `resolveForJob`.
 * - Assessments: `recordAssessments` (called by `performance` at release; idempotent per source
 *   version, a newer version supersedes) and `withdrawAssessments`, both server-only; reads
 *   `standing` (expected against assessed, access-checked), `standingHistory`, `standingOfPerson`.
 * - Events `competencies.assessment.recorded.v1` and `competencies.assessment.withdrawn.v1`.
 * - Operation group `observations` (ADR 0120): Competency Observations, direct assessments
 *   (`recordAssessments` with source `direct`, `respondToAssessment`), `compare`, `teamMatrix`,
 *   Reference People and the tag mappings of the hiring hand-over; see its index.
 *
 * Hidden: versioning, profile resolution and its precedence, supersession of assessments by source,
 * comparability of scale versions, reading assessed levels through the access module.
 */
export { ASSESSMENT_SOURCES, COMPETENCY_KINDS, COMPETENCY_STATES, SCOPE_KINDS } from './schema';
export type { AssessmentSourceKind, CompetencyKind, CompetencyState, LocalizedText, ScopeKind } from './schema';
export { SCOPE_PRECEDENCE } from './domain/profile';
export type { Scope, ScopeFacts } from './domain/profile';
export { competencyGroup } from './kinds';
export { catalogue, competencyDetail, competencyOf, competencyVersionsAt, competencyVersionsById, library, retireCompetency, saveCompetency } from './library';
export type {
  BehaviourInput, CatalogueEntry, CompetencyDetail, CompetencyGroupView, CompetencyInput, CompetencyRow, CompetencyVersionView, EffectiveLevel,
  LibraryView,
} from './library';
export { comparableScales, publishScale, scaleVersion, scales } from './scales';
export type { PublishScaleInput, ScaleFamilyView, ScaleVersionView } from './scales';
export { profileOf, profiles, resolveForJob, resolveProfile, saveProfileRows } from './profiles';
export type { ExpectationView, ProfileView, ResolvedEntry, ResolvedProfile, SaveProfileRowsInput, ScopeInput, ScopeView } from './profiles';
export { STANDING_CAPABILITY, recordAssessments, standing, standingHistory, standingOfPerson, withdrawAssessments } from './assessments';
export type {
  AssessedLevel, AssessmentSource, PersonStandingView, RecordAssessmentsInput, RecordedAssessments, ReleasedAssessmentsInput, StandingEntryView,
  StandingHistoryEntry, StandingView,
} from './assessments';
export { assessmentRecorded, assessmentWithdrawn } from './events';
export { COMPETENCIES_TAB, competenciesTab, registerCompetencies } from './registration';
export * as competenciesInputs from './inputs';
export * from './observations';
