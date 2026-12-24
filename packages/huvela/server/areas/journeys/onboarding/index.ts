/**
 * Operation group `onboarding` of the `journeys` area, server side,
 * re-exported by the area's entry point:
 *
 * - First-day Brief and Buddy: `saveBrief`, `releaseBrief`, `chooseBuddy`.
 * - Check-ins: `holdCheckIn(ctx, { checkInId, notes, attentionPoints })`, `skipCheckIn`.
 * - Trial Reviews: `recommendTrialOutcome`; `decideTrialReview` is the effect of the Request Type
 *   `journeys.trial_decision` (`trialDecisionRequestType`), run by the approvals module when HR
 *   decides; `watchTrial` (for the composition file's reactions) schedules each term's review.
 * - Reads: `onboarding(ctx, { journeyId })`, `trialReviews(ctx, { state? })`, `myOnboardings(ctx)`.
 * - For the composition file: the Journey Actions (`onboardingActions`), the due work
 *   (`journeys.checkInDue`, `journeys.trialReviewDue`, `journeys.trialReviewEscalation`) with
 *   their handlers, the Notification types, the Catalog kind and `registerOnboarding`.
 * - Events `journeys.onboarding.milestoneReached.v1`, `journeys.checkIn.held.v1`,
 *   `journeys.trialReview.opened.v1` and `journeys.trialReview.decided.v1`.
 * - The shipped onboarding template (`ONBOARDING_TEMPLATE`), installed with the engine's defaults.
 *
 * Hidden: who takes part in which Journey, the Data Class of each field and who reads it, when a
 * review opens, escalates and lapses, what each outcome asks of the people area, which Task a
 * record completes. No Onboarding Survey; no score anywhere.
 */
export {
  ATTENTION_STATES, CHECK_IN_STATES, DEFAULT_MILESTONES, SKIP_REASONS, TRIAL_OUTCOMES, TRIAL_REVIEW_LEAD_DAYS, TRIAL_REVIEW_STATES, trialReviewDays,
} from './domain/model';
export type { AttentionState, CheckInState, SkipReason, TrialOutcome, TrialReviewState } from './domain/model';
export { ACTIONS as ONBOARDING_ACTIONS, BUDDY_ROLE, TRIAL_DECISION, briefKind, checkInKind, trialReviewKind } from './kinds';
export { chooseBuddy, releaseBrief, saveBrief } from './briefs';
export type { BriefChanged, SaveBriefInput } from './briefs';
export { holdCheckIn, onCheckInDue, skipCheckIn } from './check-ins';
export type { AttentionPointInput, CheckInChanged, HoldCheckInInput, SkipCheckInInput } from './check-ins';
export { decideTrialReview, onTrialReviewDue, onTrialReviewEscalation, recommendTrialOutcome, trialDecisionRequestType, watchTrial } from './trial-reviews';
export type { RecommendTrialOutcomeInput, TrialReviewChanged } from './trial-reviews';
export { myOnboardings, onboarding, trialReviews } from './reads';
export type { AttentionPointView, BriefView, CheckInView, MyOnboarding, OnboardingView, TrialReviewFilters, TrialReviewView } from './reads';
export { onboardingActions } from './actions';
export { attentionTopic } from './catalogs';
export { checkInHeld, milestoneReached, trialReviewDecided, trialReviewOpened } from './events';
export { checkInDueWork, trialReviewDueWork, trialReviewEscalationWork } from './work';
export { briefReleasedType, onboardingNotificationTypes, trialReviewDueType, trialReviewEscalatedType } from './notices';
export { ONBOARDING_TEMPLATE } from './template';
export { registerOnboarding } from './registration';
export * as onboardingInputs from './inputs';
