/**
 * Operation group `onboarding` of the `journeys` area, client side: the reads and commands of
 * `/api/huvela/ui/journeys/onboarding`, `BriefCard` (the First-day Brief and its form),
 * `CheckInPanel` (Check-ins with their hold and skip forms), `TrialReviewCard` (the manager's
 * recommendation), `OnboardingPanel` (everything of one onboarding, for the team, HR and the
 * newcomer), `MyOnboarding` (the newcomer's and the buddy's part of My journey) and
 * `TrialReviewList` (HR's worklist). Never imports `server/`.
 */
export { useMyOnboardings, useOnboarding, useOnboardingCommands, useTrialReviews } from './queries';
export type { AttentionPointBody } from './queries';
export { addDays, onboardingMarkers } from './shapes';
export type { CheckInMarker, OnboardingMarkers, TrialMarker } from './shapes';
export { ATTENTION_TOPIC_KIND, CHECK_IN_STATES, SKIP_REASONS, TRIAL_OUTCOMES, TRIAL_REVIEW_STATES } from './types';
export type {
  AttentionPointView, BriefView, CheckInState, CheckInView, MyOnboarding as MyOnboardingView, OnboardingRole, OnboardingView, SkipReason, TrialOutcome, TrialReviewState,
  TrialReviewView,
} from './types';
export { default as BriefCard } from './BriefCard.vue';
export { default as CheckInPanel } from './CheckInPanel.vue';
export { default as TrialReviewCard } from './TrialReviewCard.vue';
export { default as OnboardingPanel } from './OnboardingPanel.vue';
export { default as MyOnboarding } from './MyOnboarding.vue';
export { default as TrialReviewList } from './TrialReviewList.vue';
