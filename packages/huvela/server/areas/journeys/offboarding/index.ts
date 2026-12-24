/**
 * Operation group `offboarding` of the `journeys` area, server side (ADR 0082, ADR 0083),
 * re-exported by the area's entry point:
 *
 * - The case: `requestOffboarding` (the worker resigns, or the line manager asks), `openOffboarding`
 *   (HR), `withdrawOffboarding`, `addToNeedToKnow`; the people area's termination step opens a case
 *   through `openOffboardingFromPeople`.
 * - Planning and the decision: `planOffboarding` and `reviseOffboardingPlan` (a Notice Record
 *   revision from the pack's plan and the termination draft in `people`, in one command), `assess`
 *   and `attest` (the Dismissal Assessment), `submitForDecision` (the termination's own Approval
 *   Case is the one decision; an employer's dismissal is authorised, `people.movement_case`).
 * - `recordCommunication`: the Movement is applied and `journeys.offboarding.communicated.v1`
 *   published only here.
 * - After it: `saveHandover`, `offerExitConversation`, `recordExitConversation`, `setRehireNote`,
 *   `confirmRehireNote`, `closeOffboarding`.
 * - Reads: `offboardingCases`, `offboardingCase`, `noticeFacts` (for payroll).
 * - For the composition file: `registerOffboarding`, `terminationGuard` (the guard of
 *   `termination`), `onTerminationChanged` (the reaction to the people events), the Notification
 *   type.
 *
 * Hidden: who may see an undisclosed case (its Need-to-know List and
 * `huvela.offboarding.undisclosed`), when the termination is applied, the pack's plan or the
 * `generic` rule, the protection sources expected and what an `unknown` needs, which Modality is
 * authorised rather than applied at approval.
 */
export {
  ACKNOWLEDGEMENTS, AUTHORIZED_MODALITIES, CASE_STATES as OFFBOARDING_STATES, COMMUNICATION_MODES, DEPARTURE_FACTORS, EXIT_OUTCOMES, EXIT_STATES, FINDING_OUTCOMES, HANDOVER_STATES, NOTICE_SOURCES,
  NOTIFYING_PARTIES, REDUCED_HOURS_OPTIONS, REGIMES, REHIRE_CATEGORIES, REHIRE_STATES,
} from './domain/model';
export type {
  Acknowledgement, CaseState as OffboardingState, CommunicationMode, DepartureFactor, ExitOutcome, ExitState, FindingOutcome, HandoverState, NoticeSource, NotifyingParty,
  ReducedHoursOption, Regime, RehireCategory, RehireState, StoredFinding,
} from './domain/model';
export { offboardingCaseKind } from './kinds';
export { offboardingClosed, offboardingCommunicated } from './events';
export { offboardingNotificationTypes } from './notices';
export { addToNeedToKnow, openOffboarding, openOffboardingFromPeople, requestOffboarding, withdrawOffboarding } from './cases';
export type { CaseChanged as OffboardingChanged, NeedToKnowInput, OpenOffboardingInput, RequestOffboardingInput, WithdrawOffboardingInput } from './cases';
export { onTerminationChanged, planOffboarding, reviseOffboardingPlan, submitForDecision } from './planning';
export type { PlanInput as OffboardingPlanInput, PlanView, ReviseInput as ReviseOffboardingPlanInput } from './planning';
export { assess, attest, terminationGuard } from './assessment';
export type { AssessmentView, AttestInput } from './assessment';
export { recordCommunication } from './communication';
export type { RecordCommunicationInput } from './communication';
export { closeOffboarding, confirmRehireNote, offerExitConversation, recordExitConversation, saveHandover, setRehireNote } from './after';
export type { ExitChanged, HandoverItemInput, OfferExitInput, RecordExitInput, RehireChanged, SaveHandoverInput, SetRehireNoteInput } from './after';
export { noticeFacts, offboardingCase, offboardingCases } from './reads';
export type {
  CaseSummary as OffboardingCaseSummary, CommunicationView, ExitView, HandoverItemView, HoldingView, MemberView, NoticeView, OffboardingCaseFilters, OffboardingCaseView, RehireView,
} from './reads';
export { registerOffboarding } from './registration';
export * as offboardingInputs from './inputs';
export { departureFactorAnalytics, earlyExitAnalytics } from './analytics';
