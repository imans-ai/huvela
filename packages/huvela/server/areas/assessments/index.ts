/**
 * Server entry point of the `assessments` area (ADR 0133): Assessment
 * Instruments and their gates, campaigns, Applications, results, Feedback Sessions and Result
 * Shares, for development only and never about candidates. It imports only `people`, `org` and the
 * kernel.
 *
 * The module's only public surface (ADR 0010).
 *
 * - Catalogue: `saveInstrument`, `makeAvailable`, `suspendInstrument`, `recordClassification`,
 *   `recordTranslationReview`, `catalogue` (what the viewer may start, and why not), `instruments`
 *   (the administration checklist).
 * - Applications: `offer`, `notice`, `start`, `accept`, `decline`, `applicationToAnswer`,
 *   `saveDraft`, `complete`, `myApplications`, `campaignTotals` and `campaigns` (only for ten or more
 *   invited: the invited count and completion as a bucket).
 * - Results: `myResult`, `deleteMyResult`, `share`, `revokeShare`, `sharedWithMe`, `sharedResult`,
 *   `resultLink` (what a development plan stores), `saveReflection`, `recordExternalResult`;
 *   `endChangedManagerShares` for the management-change subscription.
 * - Professionals: `registerProfessional`, `professionals`, `recordFeedbackSession`,
 *   `releaseResult`, `professionalWorklist`, `professionalResult`.
 * - Pack port `assessments.applicationRules` (`./ports.ts`): `classificationsRequired`,
 *   `checkApplication`.
 *
 * Hidden: scoring (the mean of keyed items, reverse-keyed from the other end, to one decimal, only
 * when every item of a factor is answered); the rights, translation, classification and
 * professional gates; the engine's identified Collection, Admissions and drafts; the self, share
 * and professional read paths, the only three (no Grant opens a result); share expiry, validity and
 * the manager check; deletion across the engine and the area to a stub without scores; the
 * campaign totals' minimum. Never built: candidates, expected profiles, fit, sorting, filtering,
 * columns, exports, aggregates or team maps by score, scores in events.
 */
export {
  ADMINISTRATION_MODES, ALLOWED_USES, APPLICATION_STATES, FEEDBACK_MODES, FEEDBACK_RULES, INSTRUMENT_ORIGINS, INSTRUMENT_STATES, LOCALE_STATUSES, RESULT_ORIGINS,
  RESULT_STATES, RIGHTS_BASES, SHARE_END_REASONS,
} from './schema';
export type {
  AdministrationMode, ApplicationState, FeedbackMode, FeedbackRule, InstrumentOrigin, InstrumentState, LocaleStatus, LocalizedText, ResultOrigin, ResultState,
  RightsBasis, ShareEndReason,
} from './schema';
export { ASSESSMENTS_APPLY, ASSESSMENTS_MANAGE, ASSESSMENTS_USE } from './kinds';
export {
  catalogue, instruments, makeAvailable, recordClassification, recordTranslationReview, saveInstrument, suspendInstrument,
} from './catalogue';
export type { CatalogueEntry, ClassificationInput, InstrumentSaved, InstrumentView, SaveInstrumentInput, TranslationReviewInput } from './catalogue';
export type { GateRefusal, GatesView } from './gates';
export {
  CAMPAIGN_LIMIT, accept, applicationToAnswer, campaignTotals, campaigns, complete, decline, myApplications, notice, offer, saveDraft, start,
} from './applications';
export type {
  ApplicationCompleted, ApplicationStarted, ApplicationToAnswer, CampaignView, MyApplication, NoticeAcceptance, NoticeView, OfferInput,
} from './applications';
export {
  TEXT_LIMIT, deleteMyResult, endChangedManagerShares, myResult, recordExternalResult, resultLink, revokeShare, saveReflection, share, sharedResult, sharedWithMe,
} from './results';
export type {
  ExternalResultInput, FactorLine, MyResultView, ResultFacts, ResultLink, ShareInput, ShareView, SharedResultView, SharedWithMe,
} from './results';
export {
  professionalResult, professionalWorklist, professionals, recordFeedbackSession, registerProfessional, releaseResult,
} from './professionals';
export type { ProfessionalInput, ProfessionalView, WorklistEntry } from './professionals';
export {
  CAMPAIGN_TOTALS_MINIMUM, COMPLETION_BUCKETS, DEFAULT_RETAKE_MONTHS, DEFAULT_SHARE_DAYS, DEFAULT_VALIDITY_MONTHS, MAX_SHARE_DAYS, RECIPIENT_KINDS,
} from './domain/lifecycle';
export type { CampaignTotals, CompletionBucket, RecipientKind, ShareState } from './domain/lifecycle';
export { SHIPPED_CODE } from './shipped';
export { professionalApplicationMembers, professionalResultMembers, registerAssessments, shareMembers } from './registration';
export * as assessmentsInputs from './inputs';
export { registerProfessional as createProfessional } from './professionals';
