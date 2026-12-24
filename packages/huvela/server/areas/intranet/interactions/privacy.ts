/**
 * Processing Registry declarations of operation group `interactions` of the `intranet` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `intranet.social_participation`: posts, comments and their revisions, reactions, mentions and
 *   Community Guidelines confirmations; classes `internal_content` (what people write, and who
 *   wrote it) and `intranet_activity` (who reacted, whom a text names, who confirmed); basis
 *   legitimate interest, the person's participation being voluntary, pending validation. Each post
 *   and comment ends on its own day through its item clock: 24 months from publication, or 30 days
 *   after its author deleted it. The export returns the person's own posts, comments, reactions and
 *   confirmations, with nobody else's text. The erase handler deletes a post or comment without
 *   replies, removes the text and the authorship of one with replies ("removed at the author's
 *   request"), and deletes reactions, mentions and confirmations; a post or comment tied to a
 *   moderation case stays, restricted, under the case's own retention.
 * - The images and PDF files of posts and comments (`intranet_attachment` and their Documents) go
 *   with their post or comment: by its item clock, and on an erasure, whether its text is deleted
 *   or replaced.
 *
 * The content is shared across the Legal Entities of the Organization, which for a foreign entity
 * is an international transfer.
 */
import { and, eq, ne } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { disposeAttachments } from '../publications/attachments';
import { intranetAttachment, intranetPost, intranetPublication, intranetPublicationVariant } from '../publications/schema';
import { intranetModerationCase } from '../moderation/schema';
import { SOCIAL_ACTIVITY, SOCIAL_RETENTION } from './kinds';
import { disposePost } from './signals';
import { exportPollVotes, erasePollVotes } from './polls';
import { intranetPoll, intranetPollVote } from './poll-schema';
import { intranetComment, intranetCommentRevision, intranetGuidelinesConfirmation, intranetMention, intranetReaction } from './schema';

async function exportOwn(ctx: OperationContext, personId: Id) {
  const org = ctx.organization.id;
  const posts = await ctx.tx.select({ id: intranetPublication.id, publishedAt: intranetPublication.publishedAt, text: intranetPublicationVariant.bodyText })
    .from(intranetPublication)
    .innerJoin(intranetPublicationVariant, and(eq(intranetPublicationVariant.organizationId, org), eq(intranetPublicationVariant.versionId, intranetPublication.publishedVersionId)))
    .where(and(eq(intranetPublication.organizationId, org), eq(intranetPublication.kind, 'post'), eq(intranetPublication.authorPersonId, personId)));
  const comments = await ctx.tx.select({ id: intranetComment.id, publicationId: intranetComment.publicationId, postedAt: intranetComment.postedAt, text: intranetCommentRevision.bodyText })
    .from(intranetComment)
    .innerJoin(intranetCommentRevision, and(eq(intranetCommentRevision.organizationId, org), eq(intranetCommentRevision.id, intranetComment.currentRevisionId)))
    .where(and(eq(intranetComment.organizationId, org), eq(intranetComment.authorPersonId, personId)));
  const reactions = await ctx.tx.select({ targetKind: intranetReaction.targetKind, targetId: intranetReaction.targetId, code: intranetReaction.code })
    .from(intranetReaction).where(and(eq(intranetReaction.organizationId, org), eq(intranetReaction.personId, personId)));
  const guidelines = await ctx.tx.select({ version: intranetGuidelinesConfirmation.number, confirmedAt: intranetGuidelinesConfirmation.confirmedAt })
    .from(intranetGuidelinesConfirmation).where(and(eq(intranetGuidelinesConfirmation.organizationId, org), eq(intranetGuidelinesConfirmation.personId, personId)));
  return { posts, comments, reactions, guidelines, votes: await exportPollVotes(ctx, personId) };
}

async function eraseOwn(ctx: OperationContext, personId: Id, _scope: ErasureScope) {
  const org = ctx.organization.id;
  const cases = await ctx.tx.select({ targetId: intranetModerationCase.targetId }).from(intranetModerationCase).where(eq(intranetModerationCase.organizationId, org));
  const underCase = new Set(cases.map(row => row.targetId));
  const now = ctx.clock.now();
  await erasePollVotes(ctx, personId);
  await ctx.tx.delete(intranetReaction).where(and(eq(intranetReaction.organizationId, org), eq(intranetReaction.personId, personId)));
  await ctx.tx.delete(intranetMention).where(and(eq(intranetMention.organizationId, org), eq(intranetMention.personId, personId)));
  await ctx.tx.delete(intranetGuidelinesConfirmation).where(and(eq(intranetGuidelinesConfirmation.organizationId, org), eq(intranetGuidelinesConfirmation.personId, personId)));

  const comments = await ctx.tx.select().from(intranetComment).where(and(eq(intranetComment.organizationId, org), eq(intranetComment.authorPersonId, personId)));
  for (const row of comments) {
    if (underCase.has(row.id)) continue;
    const [reply] = await ctx.tx.select({ id: intranetComment.id }).from(intranetComment)
      .where(and(eq(intranetComment.organizationId, org), eq(intranetComment.parentId, row.id), ne(intranetComment.authorPersonId, personId)));
    await ctx.tx.delete(intranetCommentRevision).where(and(eq(intranetCommentRevision.organizationId, org), eq(intranetCommentRevision.commentId, row.id)));
    // Its files go either way: they are the person's content.
    await disposeAttachments(ctx, { commentIds: [row.id] });
    if (reply) {
      await ctx.tx.update(intranetComment).set({ authorPersonId: null, currentRevisionId: null, erasedAt: now }).where(eq(intranetComment.id, row.id));
      continue;
    }
    await ctx.tx.delete(intranetReaction).where(and(eq(intranetReaction.organizationId, org), eq(intranetReaction.targetKind, 'comment'), eq(intranetReaction.targetId, row.id)));
    await ctx.tx.delete(intranetMention).where(and(eq(intranetMention.organizationId, org), eq(intranetMention.commentId, row.id)));
    await ctx.tx.delete(intranetComment).where(eq(intranetComment.id, row.id));
  }

  const posts = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, org), eq(intranetPublication.kind, 'post'), eq(intranetPublication.authorPersonId, personId)));
  for (const row of posts) {
    if (underCase.has(row.id)) continue;
    const [reply] = await ctx.tx.select({ id: intranetComment.id }).from(intranetComment)
      .where(and(eq(intranetComment.organizationId, org), eq(intranetComment.publicationId, row.id)));
    if (!reply) {
      await disposePost(ctx as CommandContext, row.id);
      continue;
    }
    // Replies keep its place: the text, the files and the authorship go, the post shows "removed at the author's request".
    await disposeAttachments(ctx, { publicationIds: [row.id] });
    await ctx.tx.update(intranetPublicationVariant).set({ bodyHtml: '', bodyText: '' })
      .where(and(eq(intranetPublicationVariant.organizationId, org), eq(intranetPublicationVariant.publicationId, row.id)));
    await ctx.tx.update(intranetPublication).set({ authorPersonId: null }).where(eq(intranetPublication.id, row.id));
    await ctx.tx.update(intranetPost).set({ erasedAt: now }).where(and(eq(intranetPost.organizationId, org), eq(intranetPost.publicationId, row.id)));
  }
  // What remains is tied to a moderation case: kept, restricted, under the case's retention.
}

export const privacy = [
  {
    activity: SOCIAL_ACTIVITY,
    purposeKey: 'huvela.intranet.interactions.privacy.social_participation',
    dataClasses: ['internal_content', 'intranet_activity'],
    tables: [intranetComment, intranetCommentRevision, intranetMention, intranetReaction, intranetGuidelinesConfirmation, intranetAttachment, intranetPoll, intranetPollVote],
    legalBasis: 'legitimate_interest',
    retention: SOCIAL_RETENTION,
    async export(ctx: OperationContext, personId: Id) {
      return exportOwn(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseOwn(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
