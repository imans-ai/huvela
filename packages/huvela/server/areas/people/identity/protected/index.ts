/**
 * Operation group `identity/protected` of the `people` area, server side: the three separate
 * records of protected characteristics, re-exported by the area's entry point.
 *
 * - Statutory Declaration: `recordStatutoryDeclaration` (fields and values from the pack serving
 *   the Legal Entity; source `self` or `transcribed`; a declined answer kept as declined).
 * - Quota Eligibility: `recordQuotaEligibility` (status, basis, assessor, dates, an evidence
 *   reference to a health Document; no clinical text).
 * - `protectedRecordOf`: the "Statutory and quota" tab (`huvela.protected.read` with `protected`).
 * - Voluntary Self-identification: `mySelfIdentification`, `recordSelfIdentification`,
 *   `withdrawSelfIdentification` (the person only; "For me › My privacy").
 * - Due work `people.quotaEligibilityExpiring`.
 * - Composition Releases (ADR 0161): `protectedAggregate(ctx, { purpose, scope, dimension, by?,
 *   period, flow? })`, the only way a protected characteristic leaves the area, as the suppressed
 *   cells of a release for the closed purposes `workforce_composition` (a quarter end) and
 *   `workforce_flows` (hires or exits over a year), read under the diversity Aggregate Entitlement
 *   and logged as an aggregate read. The cohort is built here; the Release Ledger, the
 *   membership-change and parent-difference rules and the minimum are inside.
 *
 * Hidden: the self-only rule of the Voluntary Self-identification (no Grant opens it; the privacy
 * officer sees it only inside a data-subject export), that "prefer not to say" becomes an official
 * code only through the pack's `declinedCode`, `expired` computed on the reading date, supersession of
 * earlier determinations. Never exposed: any link between the Statutory Declaration and the
 * Voluntary Self-identification, any protected record to a manager, union membership or religion.
 */
export { protectedRecordOf, recordQuotaEligibility, recordStatutoryDeclaration, writeQuotaEligibility } from './records';
export { quotaAssessmentsNeeded, verifyQuotaTranscription } from './quota-work';
export type { DeclarationView, EntityDeclarationsView, ProtectedRecordView, QuotaView, RecordQuotaEligibilityInput, RecordStatutoryDeclarationInput } from './records';
export { mySelfIdentification, recordSelfIdentification, withdrawSelfIdentification } from './self-identification';
export type { RecordSelfIdentificationInput, SelfIdentificationItem, SelfIdentificationView } from './self-identification';
export { QUOTA_EXPIRY_LEAD_DAYS, SELF_IDENTIFICATION_OPTIONS, answerState, officialDeclarationValue, quotaExpiring, quotaStatusOn } from './domain/protected';
export type { AnswerState } from './domain/protected';
export { quotaEligibilityExpiringWork } from './work';
export { prepareWorkforceComposition, protectedAggregate, readStoredComposition } from './aggregate';
export type { CompositionReleaseView, ProtectedAggregateInput, ReleaseScope } from './aggregate';
export type { PayEquityAggregateInput, PayEquityAggregateView } from './pay-equity';
export { OPEN_DIMENSIONS, RELEASE_MINIMUM } from './domain/releases';
export type { OpenDimension } from './domain/releases';
export { protectedReleaseKind, quotaEligibilityKind, selfIdentificationKind, statutoryDeclarationKind } from './kinds';
export { PROTECTED_TAB, registerProtected } from './registration';
export {
  DECLARATION_ANSWERS, DECLARATION_SOURCES, PROTECTED_PURPOSES, QUOTA_BASES, QUOTA_KINDS, QUOTA_STATUSES, RELEASE_FLOWS, RELEASE_OUTCOMES, SELF_IDENTIFICATION_ANSWERS,
  SELF_IDENTIFICATION_QUESTIONS,
} from './schema';
export type {
  DeclarationAnswer, DeclarationSource, ProtectedPurpose, QuotaBasis, QuotaKind, QuotaStatus, ReleaseFlow, ReleaseOutcome, SelfIdentificationAnswer, SelfIdentificationQuestion,
  StoredReleaseCell,
} from './schema';
export * as protectedInputs from './inputs';
export type { QuotaAssessmentSource } from './ports';
