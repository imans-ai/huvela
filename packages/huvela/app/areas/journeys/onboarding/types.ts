/**
 * The shapes the onboarding routes answer, written for the client (it imports no server code). They
 * follow `server/areas/journeys/onboarding/reads.ts`.
 */

export const CHECK_IN_STATES = ['scheduled', 'held', 'skipped'] as const;
export type CheckInState = (typeof CHECK_IN_STATES)[number];

export const SKIP_REASONS = ['absent', 'rescheduled_outside', 'not_needed', 'left'] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export const TRIAL_OUTCOMES = ['extend', 'keep', 'end'] as const;
export type TrialOutcome = (typeof TRIAL_OUTCOMES)[number];

export const TRIAL_REVIEW_STATES = ['open', 'recommended', 'decided', 'lapsed'] as const;
export type TrialReviewState = (typeof TRIAL_REVIEW_STATES)[number];

/** The Catalog of attention point topics, which the Organization edits. */
export const ATTENTION_TOPIC_KIND = 'journeys.attention_topic';

export interface BriefView {
  readonly id: string;
  readonly arrivalTime: string | null;
  readonly timeZone: string | null;
  readonly place: string | null;
  readonly link: string | null;
  readonly contactPersonId: string | null;
  readonly contactName: string | null;
  readonly contactNote: string | null;
  readonly whatToBring: string | null;
  readonly agenda: string | null;
  readonly support: string | null;
  readonly savedAt: string | null;
  readonly releasedAt: string | null;
  readonly version: number;
}

export interface AttentionPointView {
  readonly id: string;
  readonly topic: string;
  readonly note: string;
  readonly followUpOn: string | null;
  readonly state: 'open' | 'resolved';
}

export interface CheckInView {
  readonly id: string;
  readonly milestone: number;
  readonly required: boolean;
  readonly dueOn: string | null;
  readonly overdue: boolean;
  readonly state: CheckInState | null;
  readonly heldOn: string | null;
  readonly skipReason: SkipReason | null;
  readonly skipNote: string | null;
  readonly managerNotes: string | null;
  readonly newcomerNotes: string | null;
  readonly notesHidden: boolean;
  readonly attentionPoints: readonly AttentionPointView[];
  readonly version: number;
}

export interface TrialReviewView {
  readonly performanceEvidence: { readonly versionId: string; readonly reviewId: string; readonly contested: boolean } | null;
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly termEnd: string;
  readonly sequence: number;
  readonly state: TrialReviewState;
  readonly decideBy: string;
  readonly recommendation: TrialOutcome | null;
  readonly extendTo: string | null;
  readonly recommendationNote: string | null;
  readonly recommendedAt: string | null;
  readonly approvalCaseId: string | null;
  readonly outcome: TrialOutcome | null;
  readonly decidedAt: string | null;
  readonly movementId: string | null;
  readonly escalated: boolean;
  readonly journeyId: string | null;
  readonly link: string | null;
  readonly version: number;
}

export type OnboardingRole = 'subject' | 'manager' | 'buddy' | 'hr';

export interface OnboardingView {
  readonly journeyId: string;
  readonly state: 'proposed' | 'open' | 'completed' | 'cancelling' | 'cancelled';
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly startDate: string | null;
  readonly as: OnboardingRole;
  readonly brief: BriefView | null;
  readonly buddy: { readonly personId: string; readonly name: string | null } | null;
  readonly checkIns: readonly CheckInView[] | null;
  readonly trialReviews: readonly TrialReviewView[] | null;
  readonly may: {
    readonly editBrief: boolean;
    readonly chooseBuddy: boolean;
    readonly holdCheckIns: boolean;
    readonly writeOwnNotes: boolean;
    readonly recommend: boolean;
  };
  readonly version: number;
}

export interface MyOnboarding {
  readonly journeyId: string;
  readonly as: 'subject' | 'manager' | 'buddy';
  readonly personName: string | null;
  readonly startDate: string | null;
}

export interface BriefChanged {
  readonly journeyId: string;
  readonly briefId: string;
  readonly released: boolean;
  readonly version: number;
}

export interface CheckInChanged {
  readonly checkInId: string;
  readonly state: CheckInState;
  readonly version: number;
}

export interface TrialReviewChanged {
  readonly trialReviewId: string;
  readonly state: TrialReviewState;
  readonly approvalCaseId: string | null;
  readonly version: number;
}

/** The fields of the First-day Brief as the form sends them. */
export interface BriefFields {
  arrivalTime: string | null;
  timeZone: string | null;
  place: string | null;
  link: string | null;
  contactPersonId: string | null;
  contactNote: string | null;
  whatToBring: string | null;
  agenda: string | null;
  support: string | null;
}
