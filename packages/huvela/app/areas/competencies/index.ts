/**
 * Client entry point of the `competencies` area (ADR 0103). Never imports `server/` (ADR 0010).
 *
 * - Screens of the library pages: `LibraryScreen`, `CompetencyScreen`, `ProfilesScreen`,
 *   `ScalesScreen`.
 * - Components other areas use (performance's forms and results, learning, career):
 *   `CompetencyPicker`, `ProficiencyLevelInput` (levels with anchors), `CompetencyStanding`
 *   (expected against assessed, bars), `ProfileSourceBadge`.
 * - Composables: `useCompetencyLibrary`, `useCompetency`, `useProficiencyScales`,
 *   `useCompetencyProfiles`, `useJobProfile`, `usePersonStanding`, `useStandingHistory`.
 * - The Person Record tab `competencies.standing`, registered with the people area's frame.
 */
import { registerRecordTab } from '../people';
import CompetenciesTab from './CompetenciesTab.vue';

/** The id of the Person Record tab; the server rule registered under the same id lists it. */
export const COMPETENCIES_TAB = 'competencies.standing';

registerRecordTab({ id: COMPETENCIES_TAB, labelKey: 'huvela.competencies.tab.label', order: 60, component: CompetenciesTab });

export {
  useCompetency, useCompetencyLibrary, useCompetencyProfiles, useJobProfile, usePersonStanding, useProficiencyScales, useStandingHistory,
} from './queries';
export { localized } from './model';
export type {
  AssessedLevel, CompetencyDetail, CompetencyGroup, CompetencyKind, CompetencyRow, CompetencyVersion, EffectiveLevel, Expectation, Library,
  LocalizedText, PersonStanding, Profile, ResolvedEntry, ResolvedProfile, ScaleFamily, ScaleLevel, ScaleVersion, Scope, ScopeKind, Standing,
  StandingEntry, StandingHistoryEntry,
} from './model';
export { default as CompetencyPicker } from './CompetencyPicker.vue';
export { default as CompetencyScreen } from './CompetencyScreen.vue';
export { default as CompetencyStanding } from './CompetencyStanding.vue';
export { default as LibraryScreen } from './LibraryScreen.vue';
export { default as ProficiencyLevelInput } from './ProficiencyLevelInput.vue';
export { default as ProfileSourceBadge } from './ProfileSourceBadge.vue';
export { default as ProfilesScreen } from './ProfilesScreen.vue';
export { default as ScalesScreen } from './ScalesScreen.vue';
export * from './observations';
