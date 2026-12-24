/**
 * The wire types of the `reviews` routes (`/api/huvela/ui/performance/forms`, `reviews`, `my-work`,
 * `my-reviews`, `team-reviews`, `history`), mirrored from the server so the client imports nothing
 * of it (ADR 0010).
 */

export type LocalizedText = Readonly<Record<string, string>>;

export const RELATIONS = ['self', 'manager', 'peer', 'report', 'other'] as const;
export type Relation = (typeof RELATIONS)[number];
export const DECLINE_REASONS = ['not_enough_exposure', 'conflict_of_interest', 'workload', 'other'] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

export const REVIEW_STATES = ['pending', 'nominating', 'collecting', 'concluding', 'calibrating', 'ready', 'released', 'interrupted', 'cancelled'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export const RATER_STATES = [
  'proposed', 'confirmed', 'invited', 'in_progress', 'submitted', 'not_included', 'declined', 'withdrawn', 'not_answered', 'not_available',
] as const;
export type RaterState = (typeof RATER_STATES)[number];

export const CONCLUSION_STATES = ['none', 'awaiting_approval', 'approved', 'returned'] as const;
export type ConclusionState = (typeof CONCLUSION_STATES)[number];

export const ACKNOWLEDGEMENTS = ['pending', 'acknowledged', 'declined', 'elapsed', 'unavailable'] as const;
export type Acknowledgement = (typeof ACKNOWLEDGEMENTS)[number];

export const REVIEW_FLAGS = [
  'no_reviewing_manager', 'manager_changed', 'insufficient_input', 'insufficient_nominees', 'manager_answer_missing', 'away', 'context_changed', 'anchor_moved',
] as const;
export type ReviewFlag = (typeof REVIEW_FLAGS)[number];

export type ReviewRole = 'reviewee' | 'reviewing_manager' | 'line_manager' | 'upper_manager' | 'hr';

export type ReviewPart
  = | 'stage'
    | 'own_form'
    | 'self_answers'
    | 'manager_answers'
    | 'raters'
    | 'computed'
    | 'conclusion'
    | 'conclusion_form'
    | 'release'
    | 'result_document'
    | 'result_summary'
    | 'acknowledgement';

/** An answer as stored: a point, `not_applicable`, a text, or nothing. */
export type AnswerValue = number | string | readonly string[] | null;
export type Answers = Readonly<Record<string, AnswerValue>>;

export interface FormPoint {
  readonly value: number;
  readonly label: LocalizedText;
  readonly anchor: LocalizedText | null;
}

export interface FormItem {
  readonly id: string;
  readonly sectionId: string;
  readonly kind: 'rating' | 'comment';
  readonly text: LocalizedText;
  readonly help: LocalizedText | null;
  readonly points: readonly FormPoint[];
  readonly allowNotApplicable: boolean;
  readonly required: boolean;
  readonly weight: number;
  /** The comment asked for when the answer is at or below `atOrBelow`. */
  readonly comment: { readonly itemId: string; readonly atOrBelow: number } | null;
  readonly competency: { readonly competencyId: string; readonly code: string; readonly versionId: string; readonly scaleVersionId: string; readonly expectedLevel: number } | null;
}

export interface FormSection {
  readonly id: string;
  readonly instrument: 'questions' | 'competencies' | 'goals';
  readonly title: LocalizedText;
  readonly description: LocalizedText | null;
  readonly items: readonly FormItem[];
}

export interface FormView {
  readonly relation: Relation;
  readonly sections: readonly FormSection[];
}

/** `GET forms/[raterId]`: one of the viewer's forms with its draft. */
export interface FormScreen {
  readonly raterId: string;
  readonly reviewId: string;
  readonly relation: Relation;
  readonly state: RaterState;
  readonly version: number;
  readonly reviewState: ReviewState;
  readonly cycleName: string;
  readonly reviewee: string;
  readonly due: string;
  readonly cutoff: string;
  readonly form: FormView;
  readonly goals: { readonly takenAt: string; readonly snapshot: GoalSnapshot } | null;
  readonly recognitions: readonly { readonly id: string; readonly givenAt: string; readonly author: string | null; readonly excerpt: string | null }[];
  readonly selectedRecognitionIds: readonly string[];
  readonly draft: { readonly answers: Answers; readonly version: number } | null;
  readonly submitted: Answers | null;
  readonly returnedReason: string | null;
  readonly editable: boolean;
  readonly reopenable: boolean;
  readonly notice?: { readonly version: string; readonly acknowledged: boolean; readonly commentsToReviewee: 'verbatim' | 'manager_summary' } | null;
}

export interface DraftSaved {
  readonly raterId: string;
  readonly draftVersion: number;
}

export interface Submitted {
  readonly raterId: string;
  readonly state: RaterState;
  readonly reviewState: ReviewState;
}

export interface LabelView {
  readonly code: string;
  readonly name: LocalizedText;
}

export interface RatingLabel extends LabelView {
  readonly from: string;
  readonly rank: number;
}

export interface AnswerBlock {
  readonly form: FormView;
  readonly answers: Answers | null;
  readonly state: RaterState;
}

export interface ReleasedAnswer {
  readonly point: number | null;
  readonly label: LocalizedText | null;
  readonly notApplicable: boolean;
  readonly text: string | null;
}

export interface ReleasedSection {
  readonly id: string;
  readonly title: LocalizedText;
  readonly label: LabelView | null;
  readonly items: readonly {
    readonly id: string;
    readonly kind: 'rating' | 'comment';
    readonly text: LocalizedText;
    readonly answers: Readonly<Partial<Record<Relation, ReleasedAnswer>>>;
    readonly competency: { readonly expectedLevel: number; readonly expectedName: LocalizedText | null } | null;
  }[];
}

/** What the Result Document shows. */
export interface GoalSnapshot {
  readonly goals: readonly { readonly ref: string; readonly title: string; readonly attainment: number | null; readonly final: boolean }[];
  readonly context: readonly { readonly ref: string; readonly title: string }[];
}

export interface ReleasedContent {
  readonly goals?: GoalSnapshot;
  readonly cycleName: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly templateName: LocalizedText;
  readonly reviewee: string;
  readonly reviewingManager: string | null;
  readonly relations: readonly Relation[];
  readonly sections: readonly ReleasedSection[];
  readonly conclusion: { readonly summary: string };
  readonly finalRating: LabelView | null;
  readonly selfNotAvailable: boolean;
}

/** `GET reviews/[reviewId]`: one review as the viewer's role sees it at its stage. */
export interface ReviewView {
  readonly goals: { readonly takenAt: string; readonly snapshot: GoalSnapshot } | null;
  readonly potential?: { readonly items: readonly { id: string; text: LocalizedText }[]; readonly labels: readonly { code: string; name: LocalizedText }[]; readonly entry: { rating: string; answers: Record<string, number>; justification: string } | null; readonly calibrated: string | null } | null;
  readonly calibration?: { readonly overall: { name: LocalizedText } | null; readonly changed: boolean; readonly needsOpening: boolean; readonly returnedReason: string | null; readonly waived: boolean } | null;
  readonly potentialRecorded?: boolean;
  readonly anonymous: {
    readonly cut: 'none' | 'pooled' | 'relations';
    readonly canRedact: boolean;
    readonly items: Readonly<Record<string, LocalizedText>>;
    readonly minGroupSize: number;
    readonly groups: readonly { relations: readonly string[]; responses: number; items: readonly { item: string; suppressed: boolean; count?: number; distribution?: readonly { value: number | string; count: number }[] }[] }[];
    readonly texts: readonly { handle: string; item: string; text: string }[];
  } | null;
  readonly nominations: {
    readonly relations: readonly ('peer' | 'other')[];
    readonly answered: number;
    readonly added: number;
    readonly rows: readonly { id: string; displayName: string; relation: Relation; state: string; version: number; declineReason: string | null }[];
  } | null;
  readonly id: string;
  readonly version: number;
  readonly role: ReviewRole;
  readonly parts: readonly ReviewPart[];
  readonly state: ReviewState;
  readonly cycle: {
    readonly id: string;
    readonly name: string;
    readonly period: { readonly from: string; readonly to: string };
    readonly answeringDue: string;
    readonly answeringCutoff: string;
    readonly conclusionDue: string;
    readonly releaseFrom: string;
    readonly releaseUntil: string;
  };
  readonly template: { readonly name: LocalizedText; readonly number: number; readonly developmentOnly: boolean; readonly releaseMode: string };
  readonly reviewee: { readonly personId: string; readonly displayName: string };
  readonly reviewingManager: { readonly personId: string; readonly displayName: string } | null;
  readonly ownRater: { readonly id: string; readonly relation: Relation; readonly state: RaterState } | null;
  readonly flags: readonly ReviewFlag[] | null;
  readonly raters: readonly { readonly id: string; readonly relation: Relation; readonly displayName: string; readonly state: RaterState; readonly submittedAt: string | null; readonly version: number }[] | null;
  readonly selfAnswers: AnswerBlock | null;
  readonly managerAnswers: AnswerBlock | null;
  readonly computed: { readonly value: string | null; readonly suggested: LabelView | null } | null;
  readonly scale: readonly RatingLabel[] | null;
  readonly conclusion: {
    readonly revision: number;
    readonly summary: string;
    readonly decided: LabelView | null;
    readonly justification: string | null;
    readonly state: ConclusionState;
    readonly submittedAt: string;
  } | null;
  readonly conclusionState: ConclusionState | null;
  readonly result: { readonly number: number; readonly content: ReleasedContent; readonly releasedAt: string; readonly documentId: string | null } | null;
  readonly resultActions: {
    readonly contest: { readonly deadline: string; readonly canOpen: boolean } | null;
    readonly latestContest: { readonly caseId: string; readonly ground: string; readonly text: string; readonly state: string; readonly reasoning: string | null;
      readonly files: readonly { readonly id: string; readonly versionId: string; readonly name: string }[] | null; readonly reassessmentReviewId: string | null; } | null;
    readonly decidingVersion: number | null;
    readonly canAmend: boolean;
  } | null;
  readonly acknowledgement: {
    readonly state: Acknowledgement | null;
    readonly reply: string | null;
    readonly acknowledgedAt: string | null;
    readonly conversationHeldOn: string | null;
    readonly acceptance: { readonly requestId: string; readonly contentHash: string; readonly statement: string } | null;
  } | null;
  readonly resultSummary: { readonly finalRating: LabelView | null; readonly summary: string; readonly releasedAt: string } | null;
}

/** `GET my-work`: a form to write, a Conclusion to write or a result to release. */
export interface WorkItem {
  readonly kind: 'form' | 'conclusion' | 'release';
  readonly reviewId: string;
  readonly raterId: string | null;
  readonly relation: Relation | null;
  readonly reviewee: string;
  readonly self: boolean;
  readonly cycleName: string;
  readonly due: string;
  readonly state: RaterState | ReviewState;
  readonly returnedReason: string | null;
}

/** `GET my-reviews`. */
export interface MyReviewRow {
  readonly id: string;
  readonly cycleName: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly state: ReviewState;
  readonly finalRating: LabelView | null;
  readonly releasedAt: string | null;
  readonly acknowledgement: Acknowledgement | null;
  readonly selfRaterId: string | null;
  readonly selfState: RaterState | null;
}

/** `GET team-reviews`: the reviews the viewer conducts. */
export interface TeamReviewRow {
  readonly id: string;
  readonly reviewee: string;
  readonly cycleName: string;
  readonly state: ReviewState;
  readonly selfState: RaterState | null;
  readonly managerState: RaterState | null;
  readonly managerRaterId: string | null;
  readonly conclusionState: ConclusionState;
  readonly flags: readonly ReviewFlag[];
  readonly due: string;
}

/** `GET history/[personId]`. */
export interface HistoryEntry {
  readonly reviewId: string;
  readonly cycleName: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly template: { readonly name: LocalizedText; readonly number: number };
  readonly finalRating: LabelView | null;
  readonly sections: readonly { readonly title: LocalizedText; readonly label: LabelView | null }[];
  readonly summary: string;
  readonly releasedAt: string;
  readonly acknowledgement: Acknowledgement | null;
}

export interface ConclusionResult {
  readonly reviewId: string;
  readonly conclusionId: string;
  readonly revision: number;
  readonly state: ReviewState;
  readonly conclusionState: ConclusionState;
}
