/**
 * The closed vocabularies and pure rules of posts, comments, reactions and the Community
 * Guidelines. No I/O: the groups' commands and reads call these.
 */
import { Duration } from '../../../../kernel/quantities';
import { Instant } from '../../../../kernel/time';

/** The four reactions, fixed in code: one per person per target. */
export const REACTIONS = ['like', 'celebrate', 'support', 'thanks'] as const;
export type Reaction = (typeof REACTIONS)[number];

export const isReaction = (value: string): value is Reaction => (REACTIONS as readonly string[]).includes(value);

/** What a reaction, a Content Report or a deletion is about. */
export const TARGET_KINDS = ['publication', 'comment'] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

/** A comment's moderation state, as a Publication's. */
export const COMMENT_MODERATION_STATES = ['clear', 'held', 'hidden_under_review', 'removed'] as const;
export type CommentModerationState = (typeof COMMENT_MODERATION_STATES)[number];

/** The longest visible text of a post and of a comment. */
export const POST_MAX = 5000;
export const COMMENT_MAX = 2000;

/** How many people one post or comment may mention (no mass mention). */
export const MAX_MENTIONS = 10;

/** How long a post or comment its author deleted stays restorable before it is purged. */
export const OWN_DELETION_DAYS = 30;

/** How long posts and comments of social Spaces are kept from publication. */
export const SOCIAL_RETENTION_DAYS = 730;

/**
 * Rate limits per person (automatic safeguards without AI): at most `count` of a kind in the last
 * `minutes`: five posts and twenty comments an hour.
 */
export const RATE_LIMITS = {
  post: { count: 5, minutes: 60 },
  comment: { count: 20, minutes: 60 },
} as const;
export type RateLimited = keyof typeof RATE_LIMITS;

/**
 * Whether one more of `kind` would pass the limit, given the instants of the person's recent ones;
 * when it would, the instant from which the next one is accepted.
 */
export function rateLimit(kind: RateLimited, recent: readonly Instant[], now: Instant): { readonly allowed: true } | { readonly allowed: false; readonly retryAt: Instant } {
  const limit = RATE_LIMITS[kind];
  const since = Instant.minus(now, Duration.minutes(limit.minutes));
  const inWindow = recent.filter(at => Instant.isAfter(at, since)).sort(Instant.compare);
  if (inWindow.length < limit.count) return { allowed: true };
  const oldest = inWindow[inWindow.length - limit.count]!;
  return { allowed: false, retryAt: Instant.plus(oldest, Duration.minutes(limit.minutes)) };
}

/** Why a mentioned person is shown as plain text and notified of nothing, or `null`: a chip and a notice. */
export type MentionOutcome = 'cannot_see' | 'restricted' | 'former' | 'self' | null;

export function mentionOutcome(input: { readonly self: boolean; readonly standing: 'current' | 'former' | 'restricted'; readonly canSee: boolean }): MentionOutcome {
  if (input.standing === 'restricted') return 'restricted';
  if (input.standing === 'former') return 'former';
  if (!input.canSee) return 'cannot_see';
  if (input.self) return 'self';
  return null;
}

/** The shown state of a post or comment in a thread, after deletion, erasure and moderation. */
export type ShownState = 'visible' | 'deleted_by_author' | 'erased' | 'removed' | 'hidden' | 'held';

/**
 * What a viewer is shown of one post or comment: its text only when `visible` (or, for its author
 * and moderators, also when hidden or held, flagged); a tombstone otherwise.
 */
export function shownState(input: {
  readonly moderation: CommentModerationState;
  readonly deleted: boolean;
  readonly erased: boolean;
  readonly authorOrModerator: boolean;
}): { readonly state: ShownState; readonly text: boolean } {
  if (input.erased) return { state: 'erased', text: false };
  if (input.deleted) return { state: 'deleted_by_author', text: false };
  if (input.moderation === 'removed') return { state: 'removed', text: input.authorOrModerator };
  if (input.moderation === 'hidden_under_review') return { state: 'hidden', text: input.authorOrModerator };
  if (input.moderation === 'held') return { state: 'held', text: input.authorOrModerator };
  return { state: 'visible', text: true };
}

/** The built-in version of the Community Guidelines, its text shipped in the three languages. */
export const BUILT_IN_GUIDELINES = 1;
