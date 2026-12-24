/**
 * The shapes the post, comment, reaction and guidelines routes answer, mirrored for the client
 * (ADR 0010: client code never imports server types). Kept in step with
 * `server/areas/intranet/interactions/` and `publications/posts.ts`.
 */
import type { AttachmentView } from '../publications/attachments';
import type { AuthorCaseView } from '../moderation/types';
import type { PersonLabel } from '../publications/types';

export const REACTIONS = ['like', 'celebrate', 'support', 'thanks'] as const;
export type Reaction = (typeof REACTIONS)[number];

export type TargetKind = 'publication' | 'comment';

export interface TargetRef {
  readonly kind: TargetKind;
  readonly id: string;
}

export interface ReactionSummary {
  readonly counts: Readonly<Record<Reaction, number>>;
  readonly mine: Reaction | null;
}

export type ShownState = 'visible' | 'deleted_by_author' | 'erased' | 'removed' | 'hidden' | 'held';

export interface AuthorAppeal {
  readonly caseId: string;
  readonly canAppeal: boolean;
  readonly appealed: boolean;
  readonly version: number;
}

export interface CommentView {
  readonly id: string;
  readonly parentId: string | null;
  readonly author: PersonLabel | null;
  readonly state: ShownState;
  readonly bodyHtml: string | null;
  readonly removalReason: string | null;
  readonly edited: boolean;
  readonly postedAt: string;
  readonly mine: boolean;
  readonly appeal: AuthorAppeal | null;
  readonly reactions: ReactionSummary;
  readonly mentions: readonly { readonly person: PersonLabel; readonly chip: boolean }[];
  /** Its images (the display image linked) and files; none for a tombstone. */
  readonly attachments: readonly AttachmentView[];
  readonly attachmentDecisions: readonly AuthorCaseView[];
  readonly version: number;
}

export interface MentionView {
  readonly person: PersonLabel;
  readonly chip: boolean;
  readonly commentId: string | null;
}

export interface ThreadView {
  readonly publicationId: string;
  readonly comments: readonly CommentView[];
  readonly commentsOpen: boolean;
  readonly canComment: boolean;
  readonly reactions: ReactionSummary;
  readonly mentions: readonly MentionView[];
  readonly guidelines: { readonly version: number; readonly confirmed: boolean };
}

export interface GuidelinesView {
  readonly version: number;
  /** The Organization's own text; `null`: the shipped text, from the locale files. */
  readonly bodyHtml: string | null;
  readonly publishedAt: string | null;
  readonly confirmed: boolean;
}

export interface ComposerView {
  readonly spaces: readonly { readonly id: string; readonly name: string; readonly mural: boolean }[];
  readonly muralPending: boolean;
  readonly canPost: boolean;
  readonly guidelines: { readonly version: number; readonly confirmed: boolean };
  readonly restriction: { readonly endsAt: string; readonly reason: string } | null;
}

/** A post's own state on its reader view. */
export interface PostState {
  readonly deleted: boolean;
  readonly restorableUntil: string | null;
  readonly erased: boolean;
  readonly mine: boolean;
  readonly moderation: { readonly caseId: string; readonly reason: string | null; readonly canAppeal: boolean; readonly appealed: boolean; readonly version: number } | null;
}

export interface Saved {
  readonly id: string;
  readonly version: number;
  readonly held?: boolean;
}

/** Whether a failure is the guidelines gate: the screen shows them, then tries again. */
export function guidelinesFailure(failure: { readonly i18nKey: string } | null): boolean {
  return failure !== null && failure.i18nKey.endsWith('.guidelines_required');
}
