/**
 * Operation group `hiring` of the `journeys` area, server side (ADR 0075, ADR 0081, ADR 0083),
 * re-exported by the area's entry point:
 *
 * - The case: `openHiringCase` (idempotent; drafts the relationship through the people area, or
 *   waits `drafting` for HR to draft it), `formalize(ctx, caseId)` (confirms through the people
 *   area, which rechecks; opens the onboarding Journey), `cancelHiring(ctx, { caseId, reason })`
 *   (cancels the relationship through the people area and the onboarding with reversal).
 * - Collection: `submitSection` (the hire, or HR in assisted entry, recorded as such) and
 *   `reviewSection(ctx, { caseId, section, outcome, reason? })`.
 * - The Hiring Document Kit: `generateKit` and `recordExternalSignature` (a hand-signed copy).
 * - Cleared to Start: `clearance(ctx, { relationshipId, date })`, and `clearanceFacts` for another
 *   area's command (assets, before activating Work Access).
 * - Reads: `hiringCases(ctx, filters)`, `hiringCase`, `teamHiring` (the manager's incoming reports,
 *   once released), `hiringParticipant(ctx)` (the participant facade) and `myHiring`.
 * - The hand-overs: `recruitingHandover` (`start`, `amend`, `cancel`; recruiting wires it to its
 *   port `recruiting.handover`) and `openHiringFromPeople` (the people area's new-person page).
 * - For the composition file: `registerHiring`, `hiringConfirmationCheck`, `startPurpose`, the
 *   Notification type and the events `journeys.hiring.opened.v1`, `.ready.v1`, `.formalized.v1`,
 *   `.cancelled.v1`.
 *
 * Hidden: which draft a case takes, the sections it starts with, when its state moves, where the
 * values wait before review and who applies them, the documents of the kit and their signers, what
 * counts for Cleared to Start and who reads which reason, who the participant is. Quota
 * Eligibility is not assessed here; the people section shows what the people area holds.
 */
export {
  CASE_SOURCES, CASE_STATES, CLEARANCE_STATES, CLEARANCE_TOPICS, ENTRY_KINDS, EXAM_STATES, KIT_STATES, PARTICIPANT_STATES, SECTION_OUTCOMES, SECTION_STATES,
  SIGNING_METHODS,
} from './domain/model';
export type {
  CaseSource, CaseState, ClearanceReason, ClearanceState, ClearanceTopic, EntryKind, ExamState, KitState, ParticipantState, SectionOutcome, SectionState,
  SigningMethod,
} from './domain/model';
export { HIRING_MANAGE, HIRING_PARTICIPATE, HIRING_VIEW, casePage, collectionSectionKind, hiringCaseKind, kitDocumentKind } from './kinds';
export { cancelHiring, formalize, onRelationshipCancelled, onRelationshipConfirmed, openHiringCase } from './cases';
export type { CancelHiringInput, CaseChanged, OpenHiringCaseInput, OpenedCase } from './cases';
export { reviewSection, submitSection } from './sections';
export type { ReviewSectionInput, SectionChanged, SubmitSectionInput } from './sections';
export { generateKit, recordExternalSignature } from './kit';
export type { KitChanged, KitDocumentChanged, RecordExternalSignatureInput } from './kit';
export { clearance, clearanceFacts } from './clearance';
export { hiringAnalytics } from './analytics';
export type { ClearanceFacts, ClearanceView } from './clearance';
export { hiringCase, hiringCases, teamHiring } from './reads';
export type { CaseSummary, HiringCaseFilters, HiringCaseView, KitDocumentView, RequestEntry, SectionView, SignerEntry, TeamHiringView } from './reads';
export { hiringParticipant, myHiring } from './participant';
export type { HiringParticipant, MyHiringView, MyKitDocument } from './participant';
export { openHiringFromPeople, recruitingHandover } from './handover';
export { hiringConfirmationCheck, startPurpose } from './checks';
export { hiringCancelled, hiringFormalized, hiringOpened, hiringReady } from './events';
export { hiringNotificationTypes, sectionReturnedType } from './notices';
export { registerHiring } from './registration';
export * as hiringInputs from './inputs';
