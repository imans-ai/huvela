/**
 * Client entry point of the `assessments` area (ADR 0133). Never imports `server/` (ADR 0010).
 *
 * - For me: `MyAssessmentsScreen` (offers, Applications under way, results, the catalogue),
 *   `ApplicationScreen` (answering, then the result), `SharedScreen` (results shared with me).
 * - Administration: `InstrumentsScreen` (gates as a checklist, reviews, availability,
 *   professionals), `CampaignsScreen` (totals only), `ProfessionalScreen` (the worklist, Feedback
 *   Sessions, release, classification).
 * - Components other screens may use: `FactorLines` (a dot on a plain line per factor, with its
 *   sentence) and `FixedStatements` (the four statements and the disclaimer, always shown).
 */
export { dotPercent, localized, statementKeys } from './model';
export type {
  ApplicationState, ApplicationToAnswer, CampaignTotals, CampaignView, CatalogueEntry, FactorLine, InstrumentView, MyApplication, MyResultView, ProfessionalView,
  ResultFacts, ResultState, SharedResultView, SharedWithMe, ShareState, ShareView, WorklistEntry,
} from './model';
export {
  useApplicationToAnswer, useAssessmentCatalogue, useCampaigns, useInstruments, useMyApplications, useMyResult, useProfessionalInstruments, useProfessionals,
  useProfessionalWorklist, useSharedResult, useSharedWithMe,
} from './queries';
export { default as ApplicationScreen } from './ApplicationScreen.vue';
export { default as CampaignsScreen } from './CampaignsScreen.vue';
export { default as FactorLines } from './FactorLines.vue';
export { default as FixedStatements } from './FixedStatements.vue';
export { default as InstrumentsScreen } from './InstrumentsScreen.vue';
export { default as MyAssessmentsScreen } from './MyAssessmentsScreen.vue';
export { default as ProfessionalScreen } from './ProfessionalScreen.vue';
export { default as SharedScreen } from './SharedScreen.vue';
