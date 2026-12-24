/**
 * The wire types of the `feedback` routes (`/api/huvela/ui/performance/feedback/*`), mirrored from
 * the server's views; client code never imports `server/`.
 */
export const FEEDBACK_FRAMEWORKS = ['none', 'sbi', 'start_stop_continue'] as const;
export type FeedbackFramework = (typeof FEEDBACK_FRAMEWORKS)[number];

/** The parts of each framework's text, in the order the composer asks them. */
export const FRAMEWORK_PARTS: Readonly<Record<FeedbackFramework, readonly string[]>> = {
  none: ['text'],
  sbi: ['situation', 'behaviour', 'impact'],
  start_stop_continue: ['start', 'stop', 'continue'],
};

export const FEEDBACK_VISIBILITIES = ['recipient', 'recipient_and_manager'] as const;
export type FeedbackVisibility = (typeof FEEDBACK_VISIBILITIES)[number];

export const REPORT_REASONS = ['abusive', 'not_about_work', 'personal_data', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const MODERATION_OUTCOMES = ['dismissed', 'redacted', 'withdrawn'] as const;
export type ModerationOutcome = (typeof MODERATION_OUTCOMES)[number];

export type InvitationState = 'pending' | 'answered' | 'declined' | 'expired';
export type FeedbackReader = 'author' | 'recipient' | 'manager';
export type LocalizedText = Readonly<Record<string, string>>;

/** The longest part of a Feedback's text. */
export const PART_MAX = 2000;
export const PROMPT_MAX = 1000;
export const NOTE_MAX = 500;
export const MAX_INVITEES = 10;

export interface PersonRef {
  readonly personId: string;
  readonly name: string | null;
}

export interface FeedbackItem {
  readonly id: string;
  readonly version: number;
  readonly reader: FeedbackReader;
  readonly author: PersonRef;
  readonly recipient: PersonRef & { readonly relationshipId: string | null };
  readonly framework: FeedbackFramework;
  readonly body: Readonly<Record<string, string>> | null;
  readonly visibility: FeedbackVisibility;
  readonly state: 'sent' | 'redacted';
  readonly opened: boolean;
  readonly editable: boolean;
  readonly archived: boolean;
  readonly competency: { readonly versionId: string; readonly name: LocalizedText } | null;
  readonly goalId: string | null;
  readonly answersRequest: boolean;
  readonly reportedByViewer: boolean;
  readonly sentAt: string;
  readonly editedAt: string | null;
}

/** `GET …/feedback/mine` and `GET …/feedback/people/[personId]`. */
export interface FeedbackView {
  readonly personId: string | null;
  readonly lens: 'self' | 'manager';
  readonly received: readonly FeedbackItem[];
  readonly given: readonly FeedbackItem[];
  /** Only on `mine`: whether the viewer is linked to a Person. */
  readonly linked?: boolean;
}

/** `GET …/feedback/recipients/[personId]`. */
export interface RecipientView {
  readonly personId: string;
  readonly name: string | null;
  readonly hasAccount: boolean;
  readonly relationships: readonly { readonly relationshipId: string; readonly legalEntityId: string; readonly manager: PersonRef | null }[];
  readonly relationshipRequired: boolean;
}

/** `GET …/feedback/options`. */
export interface FeedbackOptions {
  readonly frameworks: readonly { readonly code: FeedbackFramework; readonly parts: readonly string[] }[];
  readonly visibilities: readonly FeedbackVisibility[];
  readonly competencies: readonly { readonly versionId: string; readonly code: string; readonly name: LocalizedText }[];
}

export interface InvitationView {
  readonly id: string;
  readonly version: number;
  readonly invitee: PersonRef;
  readonly state: InvitationState;
  readonly declineReason: string | null;
  readonly feedbackId: string | null;
}

export interface RequestView {
  readonly id: string;
  readonly version: number;
  readonly askedAs: 'self' | 'manager';
  readonly subject: PersonRef & { readonly relationshipId: string | null };
  readonly prompt: string | null;
  readonly dueOn: string;
  readonly state: 'open' | 'closed';
  readonly createdAt: string;
  readonly invitations: readonly InvitationView[];
}

export interface InvitedView {
  readonly id: string;
  readonly version: number;
  readonly requestId: string;
  readonly askedAs: 'self' | 'manager';
  readonly asker: PersonRef;
  readonly subject: PersonRef;
  readonly prompt: string | null;
  readonly dueOn: string;
  readonly state: InvitationState;
  readonly answerVisibility: FeedbackVisibility;
  readonly createdAt: string;
}

/** `GET …/feedback/requests`. */
export interface MyRequests {
  readonly asked: readonly RequestView[];
  readonly invited: readonly InvitedView[];
}

export interface ModerationItem {
  readonly itemId: string;
  readonly feedback: Omit<FeedbackItem, 'reader' | 'opened' | 'editable' | 'archived' | 'reportedByViewer'>;
  readonly reports: readonly { readonly id: string; readonly reason: ReportReason; readonly note: string | null; readonly reportedAt: string; readonly by: 'recipient' | 'manager' }[];
  readonly since: string;
}

/** `GET …/feedback/moderation`. */
export interface ModerationQueue {
  readonly items: readonly ModerationItem[];
}

/** `GET …/feedback/counts`. */
export interface FeedbackCounts {
  readonly from: string;
  readonly to: string;
  readonly minimum: number;
  readonly received: { readonly items: number | null; readonly people: number | null };
  readonly given: { readonly items: number | null; readonly people: number | null };
}

export interface SendInput {
  readonly recipientPersonId?: string | null;
  readonly recipientRelationshipId?: string | null;
  readonly framework: FeedbackFramework;
  readonly body: Readonly<Record<string, string>>;
  readonly visibility: FeedbackVisibility;
  readonly competencyVersionId?: string | null;
  readonly invitationId?: string | null;
}

export interface RequestInput {
  readonly subjectPersonId?: string | null;
  readonly subjectRelationshipId?: string | null;
  readonly inviteePersonIds: readonly string[];
  readonly prompt: string | null;
  readonly dueOn: string | null;
}
