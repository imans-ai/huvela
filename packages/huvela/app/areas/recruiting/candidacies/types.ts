/**
 * What the Candidacy, Talent Profile and Message routes answer, as the screens read them (mirrors
 * the server's views; client code never imports `server/`).
 */
import type { StageKind } from '../configuration/types';

export const CANDIDACY_ORIGINS = ['applied', 'sourced', 'referred', 'internal', 'agency', 'transferred', 'imported'] as const;
export type CandidacyOrigin = (typeof CANDIDACY_ORIGINS)[number];

export const WITHDRAWAL_MEANS = ['phone', 'email_external', 'messaging_external', 'in_person', 'letter'] as const;
export type WithdrawalMeans = (typeof WITHDRAWAL_MEANS)[number];

export const MESSAGE_CHANNELS = ['email_external', 'phone', 'messaging_external', 'in_person', 'letter'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const MESSAGE_KINDS = ['receipt', 'next_step', 'interview_invitation', 'rejection', 'offer', 'pool_invitation', 'privacy_notice', 'free'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const LANGUAGE_LEVELS = ['basic', 'intermediate', 'advanced', 'fluent', 'native'] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

export type CandidacyState = 'active' | 'closed';
export type CloseOutcome = 'hired' | 'rejected' | 'withdrawn';
export type ReasonClass = 'person' | 'process' | 'candidate';
export type ViewerRole = 'recruiter' | 'hiring_manager' | 'interviewer';
export type NoteVisibility = 'team' | 'recruiters';

export interface CandidacyCard {
  readonly requirementFlags?: readonly { readonly id: string; readonly requirement: string }[];
  readonly id: string;
  readonly number: number;
  /** `null` while the identity is hidden: shown as "Candidate {number}". */
  readonly name: string | null;
  readonly stageId: string;
  readonly stageKind: StageKind | null;
  readonly state: CandidacyState;
  readonly outcome: CloseOutcome | null;
  readonly origin: CandidacyOrigin;
  readonly arrivedAt: string;
  readonly stageEnteredAt: string;
  readonly daysInStage: number;
  readonly notInformed: boolean;
  readonly flags: CandidacyFlags;
  /** The stage clock of an active Candidacy; `null` once closed. */
  readonly clock: StageClock | null;
  readonly version: number;
}

/** The flags of a Candidacy: each pauses its stage clock. */
export interface CandidacyFlags {
  readonly onHold: boolean;
  readonly holdSince: string | null;
  /** Recruiters only. */
  readonly holdReason: string | null;
  readonly holdReviewOn: string | null;
  readonly waiting: boolean;
  readonly waitingSince: string | null;
}

/** Business days in the stage against the stage's expected days; `unknown` past the calendar's coverage. */
export type StageClock
  = | { readonly status: 'running' | 'paused'; readonly elapsed: number; readonly expected: number | null; readonly overdue: boolean }
    | { readonly status: 'unknown'; readonly elapsed: null; readonly expected: number | null; readonly overdue: false };

export const BULK_ACTIONS = ['move', 'close', 'hold', 'release', 'wait', 'stop_waiting', 'message', 'add_tag', 'remove_tag'] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

/** Most Candidacies one bulk call takes (the server refuses more). */
export const MAX_BULK_ITEMS = 500;

export interface BulkItemReport {
  readonly candidacyId: string;
  readonly outcome: 'applied' | 'would_apply' | 'refused';
  readonly code: string | null;
  readonly rule: string | null;
  readonly warning: 'backward' | 'skip' | null;
}

export interface BulkResult {
  readonly id: string | null;
  readonly action: BulkAction;
  readonly preview: boolean;
  readonly items: readonly BulkItemReport[];
  readonly counts: { readonly applied: number; readonly refused: number };
}

export interface CloseReasonChoice {
  readonly id: string;
  readonly code: string;
  readonly name: string | null;
  readonly outcome: CloseOutcome;
  readonly reasonClass: ReasonClass;
  readonly requiresNote: boolean;
}

export interface BoardStage {
  readonly id: string;
  readonly kind: StageKind;
  readonly name: string;
  readonly count: number;
}

export interface BoardView {
  readonly opening: { readonly id: string; readonly number: string; readonly title: string; readonly state: string; readonly confidential: boolean; readonly takesMoves: boolean };
  readonly stages: readonly BoardStage[];
  readonly cards: readonly CandidacyCard[];
  readonly closed: { readonly count: number; readonly notInformed: number };
  readonly canManage: boolean;
  readonly viewerRole: ViewerRole | null;
  readonly closeReasons: readonly CloseReasonChoice[];
}

export interface CandidacyLine extends CandidacyCard {
  readonly closeReason: { readonly code: string; readonly name: string | null } | null;
  readonly closedAt: string | null;
}

export interface Contacts {
  readonly emails: readonly string[];
  readonly phones: readonly string[];
}

export interface Sight {
  readonly name: boolean;
  readonly contacts: boolean;
  readonly cv: boolean;
  readonly profile: boolean;
  readonly tags: boolean;
  readonly closeReason: boolean;
  readonly closeNote: boolean;
  readonly teamNotes: boolean;
  readonly recruiterNotes: boolean;
  readonly messages: boolean;
  readonly history: boolean;
}

export interface TransitionView {
  readonly event: 'created' | 'moved' | 'closed' | 'reopened' | 'past_hire';
  readonly at: string;
  readonly from: { readonly kind: StageKind; readonly name: string | null } | null;
  readonly to: { readonly kind: StageKind; readonly name: string | null } | null;
  readonly outcome: CloseOutcome | null;
  readonly reasonCode: string | null;
  readonly reason: string | null;
  readonly means: string | null;
  readonly warning: 'backward' | 'skip' | null;
}

export interface NoteView {
  readonly id: string;
  readonly visibility: NoteVisibility;
  readonly body: string | null;
  readonly retracted: boolean;
  readonly author: string | null;
  readonly mine: boolean;
  readonly at: string;
}

export interface MessageView {
  readonly id: string;
  readonly candidacyId: string;
  readonly kind: MessageKind;
  readonly subject: string;
  readonly body: string;
  readonly channel: MessageChannel;
  readonly state: 'draft' | 'recorded_sent';
  readonly expectsReply: boolean;
  readonly fromTemplate: boolean;
  readonly sentAt: string | null;
  readonly recordedByStaff: boolean;
  readonly evidenceDocumentId: string | null;
  readonly preparedAt: string;
  readonly version: number;
}

export interface PreparedMessage extends MessageView {
  readonly recipient: Contacts;
}

export interface CvView {
  readonly documentId: string;
  readonly versionId: string | null;
  readonly fileName: string | null;
}

export interface EarlierCandidacy {
  readonly candidacyId: string;
  readonly opening: { readonly id: string; readonly number: string; readonly title: string };
  readonly arrivedAt: string;
  readonly closedAt: string | null;
  readonly furthestKind: StageKind | null;
  readonly state: CandidacyState;
  readonly outcome: CloseOutcome | null;
  readonly reasonCode: string | null;
}

export type CandidacyAction
  = | 'move'
    | 'close'
    | 'withdraw'
    | 'reopen'
    | 'past_hire'
    | 'note'
    | 'note_recruiters'
    | 'message'
    | 'cannot_inform'
    | 'edit_profile'
    | 'hold'
    | 'release'
    | 'wait'
    | 'stop_waiting';

export interface CandidacyDetail {
  readonly id: string;
  readonly number: number;
  readonly opening: { readonly id: string; readonly number: string; readonly title: string; readonly state: string; readonly confidential: boolean };
  readonly person: { readonly id: string; readonly name: string | null; readonly contacts: Contacts | null };
  readonly viewerRole: ViewerRole;
  readonly sight: Sight;
  readonly state: CandidacyState;
  readonly outcome: CloseOutcome | null;
  readonly stage: { readonly id: string; readonly kind: StageKind | null; readonly name: string | null };
  readonly stageEnteredAt: string;
  readonly flags: CandidacyFlags;
  readonly clock: StageClock | null;
  readonly origin: CandidacyOrigin;
  readonly source: string | null;
  readonly closeReason: { readonly code: string; readonly name: string | null; readonly reasonClass: ReasonClass } | null;
  readonly closeNote: string | null;
  readonly closedBy: 'organization' | 'candidate' | null;
  readonly closedAt: string | null;
  readonly notInformed: boolean;
  readonly cannotInformReason: string | null;
  readonly hiredRelationshipId: string | null;
  readonly transitions: readonly TransitionView[];
  readonly notes: readonly NoteView[];
  readonly messages: readonly MessageView[] | null;
  readonly submissions: readonly { readonly number: number; readonly at: string; readonly cv: CvView | null }[];
  readonly history: readonly EarlierCandidacy[] | null;
  readonly stages: readonly { readonly id: string; readonly kind: StageKind; readonly name: string }[];
  readonly closeReasons: readonly CloseReasonChoice[];
  readonly actions: readonly CandidacyAction[];
  readonly version: number;
}

export interface FlagsResult {
  readonly id: string;
  readonly state: CandidacyState;
  readonly onHold: boolean;
  readonly holdReviewOn: string | null;
  readonly waiting: boolean;
  readonly version: number;
}

export interface CandidacyResult {
  readonly id: string;
  readonly personId: string;
  readonly openingId: string;
  readonly number: number;
  readonly state: CandidacyState;
  readonly stageId: string;
  readonly outcome: CloseOutcome | null;
  readonly version: number;
  readonly warning?: 'backward' | 'skip' | null;
}

export interface DuplicateCandidate {
  readonly personId: string;
  readonly everydayName: string;
  readonly birthDate: string | null;
  readonly reasons: readonly string[];
  readonly score: number;
}

export interface DuplicateProposals {
  readonly candidates: readonly DuplicateCandidate[];
  readonly unreachableMatch: boolean;
}

export interface ProfileExperience {
  readonly title: string;
  readonly organization: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly description: string | null;
}

export interface ProfileLanguage {
  readonly language: string;
  readonly level: LanguageLevel;
}

export interface TalentProfileView {
  readonly personId: string;
  readonly id: string | null;
  readonly headline: string | null;
  readonly summary: string | null;
  readonly experience: readonly ProfileExperience[];
  readonly education: readonly { readonly course: string; readonly institution: string | null; readonly completedOn: string | null }[];
  readonly languages: readonly ProfileLanguage[];
  readonly links: readonly { readonly label: string; readonly url: string }[];
  readonly preferences: { readonly availability?: string | null; readonly noticePeriodDays?: number | null; readonly relocation?: boolean | null } | null;
  readonly tags: readonly string[] | null;
  readonly cv: CvView | null;
  readonly canEdit: boolean;
  readonly version: number;
}

export interface MessageTemplateView {
  readonly id: string;
  readonly kind: MessageKind;
  readonly name: string;
  readonly active: boolean;
  readonly current: { readonly id: string; readonly number: number; readonly locale: string; readonly subject: string; readonly body: string };
  readonly version: number;
}

export interface OwnCandidacy {
  readonly id: string;
  readonly openingTitle: string;
  readonly status: 'in_process' | 'offer' | 'hired' | 'closed';
  readonly since: string;
}
