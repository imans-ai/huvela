/**
 * Operation group `interactions` of the `intranet` area, server side, re-exported by the area's
 * entry point.
 *
 * - Comments: `comment(ctx, { publicationId, parentId?, bodyHtml, mentions? })`, `editComment`, and
 *   `thread(ctx, { publicationId })` (the comments as the viewer sees them, with reaction counts,
 *   the viewer's own reaction and the mentions). Own deletion and restoring go through the
 *   publications group's `deleteOwn` and `restoreOwn`.
 * - Reactions: `setReaction(ctx, { target, code | null })`.
 * - The Community Guidelines: `guidelines(ctx, {})` and `confirmGuidelines(ctx, { version })`.
 * - Mentions: `mentionCandidates(ctx, { publicationId?, spaceId?, text })`.
 * - Notifications `intranet.mention`, `intranet.reply` and `intranet.comments_on_my_post` (one
 *   batched row per Publication); the item clocks of posts and comments.
 * - Attachments: `attachments` on `comment` (at most four, fixed once posted), shown on `thread`
 *   with the display image linked; `commentAttachmentAccess`, the subject authorizer of
 *   `intranet_comment` that composition registers with `documents` (whoever sees the comment's text
 *   reads its files).
 *
 * Hidden: the gate before taking part (the guidelines first, a Publishing Restriction, the rate
 * limits), one level of replies, the sanitized text and its revisions, the word list's hold,
 * tombstones for deleted, erased and removed comments with the removal reason in place, mentions
 * as plain text for whoever cannot see the content, has left or is hidden, and recipients decided
 * by the one visibility rule.
 */
export { comment, editComment, thread } from './comments';
export type { CommentInput, CommentView, ThreadView } from './comments';
export { confirmGuidelines, guidelines } from './guidelines';
export type { GuidelinesView } from './guidelines';
export { setReaction } from './reactions';
export { castPollVote, poll, savePoll } from './polls';
export type { ReactionSummary } from './reactions';
export { mentionCandidates } from './mentions';
export type { MentionView } from './mentions';
export { commentsOnMyPostType, mentionType, replyType } from './signals';
export { commentAttachmentAccess } from './attachments';
export { commentKind } from './kinds';
export { registerInteractions } from './registration';
export { BUILT_IN_GUIDELINES, COMMENT_MAX, MAX_MENTIONS, OWN_DELETION_DAYS, POST_MAX, RATE_LIMITS, REACTIONS, TARGET_KINDS } from './domain/model';
export type { Reaction, ShownState, TargetKind } from './domain/model';
export * as interactionsInputs from './inputs';
