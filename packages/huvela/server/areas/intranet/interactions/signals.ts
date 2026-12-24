/**
 * What posts and comments tell people, and the item clocks that end each one on its own day.
 *
 * - Notifications, in-app only and quiet (none is mandatory, nothing social goes outside by
 *   default): `intranet.mention` to a person named in a post or comment who can see it;
 *   `intranet.reply` to the author of the comment replied to; `intranet.comments_on_my_post` to the
 *   author of the post, one batched row per Publication. Reactions notify nobody.
 * - Item clocks: `intranet.post_retention` and `intranet.comment_retention`: 24 months from
 *   publication, or 30 days after the author deleted it, whichever comes first.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineItemClock } from '../../../kernel/privacy';
import { publicationKind, publicationPage } from '../publications/kinds';
import { disposeAttachments } from '../publications/attachments';
import { intranetPost, intranetPublication, intranetPublicationVariant, intranetPublicationVersion } from '../publications/schema';
import { OWN_DELETION_DAYS, SOCIAL_RETENTION_DAYS } from './domain/model';
import { SOCIAL_ACTIVITY, commentKind } from './kinds';
import { intranetComment, intranetCommentRevision, intranetMention, intranetReaction } from './schema';
import { disposePoll } from './polls';

export const mentionType = defineNotificationType({
  key: 'intranet.mention',
  labelKey: 'huvela.intranet.interactions.notifications.mention.label',
  titleKey: 'huvela.intranet.interactions.notifications.mention.title',
  bodyKey: 'huvela.intranet.interactions.notifications.mention.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { author: 'directory', excerpt: 'internal_content' },
  link: ({ subject }) => publicationPage(subject.id),
});

export const replyType = defineNotificationType({
  key: 'intranet.reply',
  labelKey: 'huvela.intranet.interactions.notifications.reply.label',
  titleKey: 'huvela.intranet.interactions.notifications.reply.title',
  bodyKey: 'huvela.intranet.interactions.notifications.reply.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { author: 'directory', excerpt: 'internal_content' },
  link: ({ subject }) => publicationPage(subject.id),
});

export const commentsOnMyPostType = defineNotificationType({
  key: 'intranet.comments_on_my_post',
  labelKey: 'huvela.intranet.interactions.notifications.comments_on_my_post.label',
  titleKey: 'huvela.intranet.interactions.notifications.comments_on_my_post.title',
  bodyKey: 'huvela.intranet.interactions.notifications.comments_on_my_post.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { publicationId: null, excerpt: 'internal_content' },
  link: ({ subject }) => publicationPage(subject.id),
  batchKey: params => `comments:${params.publicationId}`,
});

/** Removes a post with everything hanging from it; the disposal path calls it, so it may delete immutable rows. */
export async function disposePost(ctx: CommandContext, publicationId: Id): Promise<void> {
  await disposePoll(ctx, publicationId);
  const org = ctx.organization.id;
  const comments = await ctx.tx.select({ id: intranetComment.id }).from(intranetComment)
    .where(and(eq(intranetComment.organizationId, org), eq(intranetComment.publicationId, publicationId)));
  const commentIds = comments.map(row => row.id);
  await disposeAttachments(ctx, { publicationIds: [publicationId], commentIds });
  await ctx.tx.delete(intranetReaction).where(and(eq(intranetReaction.organizationId, org), eq(intranetReaction.publicationId, publicationId)));
  await ctx.tx.delete(intranetMention).where(and(eq(intranetMention.organizationId, org), eq(intranetMention.publicationId, publicationId)));
  if (commentIds.length > 0) {
    await ctx.tx.delete(intranetCommentRevision).where(and(eq(intranetCommentRevision.organizationId, org), inArray(intranetCommentRevision.commentId, commentIds)));
    await ctx.tx.delete(intranetComment).where(and(eq(intranetComment.organizationId, org), inArray(intranetComment.id, commentIds)));
  }
  await ctx.tx.delete(intranetPost).where(and(eq(intranetPost.organizationId, org), eq(intranetPost.publicationId, publicationId)));
  await ctx.tx.update(intranetPublication).set({ currentVersionId: null, publishedVersionId: null, approvedVersionId: null })
    .where(and(eq(intranetPublication.organizationId, org), eq(intranetPublication.id, publicationId), eq(intranetPublication.kind, 'post')));
  await ctx.tx.delete(intranetPublicationVariant).where(and(eq(intranetPublicationVariant.organizationId, org), eq(intranetPublicationVariant.publicationId, publicationId)));
  await ctx.tx.delete(intranetPublicationVersion).where(and(eq(intranetPublicationVersion.organizationId, org), eq(intranetPublicationVersion.publicationId, publicationId)));
  await ctx.tx.delete(intranetPublication).where(and(eq(intranetPublication.organizationId, org), eq(intranetPublication.id, publicationId), eq(intranetPublication.kind, 'post')));
}

/** Removes a comment, its replies and their reactions and mentions; called by the disposal path. */
export async function disposeComment(ctx: CommandContext, commentId: Id): Promise<void> {
  const org = ctx.organization.id;
  const rows = await ctx.tx.select({ id: intranetComment.id }).from(intranetComment)
    .where(and(eq(intranetComment.organizationId, org), or(eq(intranetComment.id, commentId), eq(intranetComment.parentId, commentId))));
  const ids = rows.map(row => row.id);
  if (ids.length === 0) return;
  await disposeAttachments(ctx, { commentIds: ids });
  await ctx.tx.delete(intranetReaction).where(and(eq(intranetReaction.organizationId, org), eq(intranetReaction.targetKind, 'comment'), inArray(intranetReaction.targetId, ids)));
  await ctx.tx.delete(intranetMention).where(and(eq(intranetMention.organizationId, org), inArray(intranetMention.commentId, ids)));
  await ctx.tx.delete(intranetCommentRevision).where(and(eq(intranetCommentRevision.organizationId, org), inArray(intranetCommentRevision.commentId, ids)));
  await ctx.tx.delete(intranetComment).where(and(eq(intranetComment.organizationId, org), inArray(intranetComment.id, ids)));
}

const triggers = [{ field: 'publishedOn', afterDays: SOCIAL_RETENTION_DAYS }, { field: 'deletedOn', afterDays: OWN_DELETION_DAYS }];

export const postClock = defineItemClock({
  key: 'intranet.post_retention',
  activity: SOCIAL_ACTIVITY,
  itemKind: publicationKind,
  triggers,
  dispose: async (ctx, item) => disposePost(ctx, item.item.id),
});

export const commentClock = defineItemClock({
  key: 'intranet.comment_retention',
  activity: SOCIAL_ACTIVITY,
  itemKind: commentKind,
  triggers,
  dispose: async (ctx, item) => disposeComment(ctx, item.item.id),
});
