/**
 * What a reaction, a Content Report or a moderation decision is about: a Publication or a comment,
 * resolved with its Space, its Publication and its author, and decided against the one visibility
 * rule for the viewer. A comment is visible when its Publication is and its own state shows its
 * text.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { attachmentStates } from '../moderation/attachment-state';
import { variantsOf } from '../publications/content';
import { intranetAttachment, intranetPost, intranetPublication } from '../publications/schema';
import { type PublicationRow, type SpaceRow, type Subject, canSee } from '../publications/visibility';
import { findSpace } from '../spaces/spaces';
import { type CommentModerationState, type TargetKind, shownState } from './domain/model';
import { notFound } from './errors';
import { intranetComment, intranetCommentRevision } from './schema';

export type CommentRow = typeof intranetComment.$inferSelect;
export type PostRow = typeof intranetPost.$inferSelect;

export interface TargetRef {
  readonly kind: TargetKind;
  readonly id: Id;
}

/** Attachment targets use the stable Document id across Publication revisions. */
export type ModerationTargetRef = TargetRef | { readonly kind: 'attachment'; readonly id: Id };

export interface Target {
  readonly ref: ModerationTargetRef;
  readonly publication: PublicationRow;
  readonly space: SpaceRow;
  readonly comment: CommentRow | null;
  readonly attachment?: typeof intranetAttachment.$inferSelect;
  readonly attachmentPublished?: boolean;
  readonly authorPersonId: Id | null;
  readonly moderation: CommentModerationState;
  /** Deleted by its author, or its text removed at the author's request. */
  readonly gone: boolean;
}

export async function findPublicationRow(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PublicationRow> {
  const query = ctx.tx.select().from(intranetPublication).where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('publication');
  return row;
}

export async function postOf(ctx: OperationContext, publicationId: Id): Promise<PostRow | null> {
  const [row] = await ctx.tx.select().from(intranetPost)
    .where(and(eq(intranetPost.organizationId, ctx.organization.id), eq(intranetPost.publicationId, publicationId)));
  return row ?? null;
}

export async function findComment(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CommentRow> {
  const query = ctx.tx.select().from(intranetComment).where(and(eq(intranetComment.organizationId, ctx.organization.id), eq(intranetComment.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('comment');
  return row;
}

/** The target a ref names. */
export async function resolveTarget(ctx: OperationContext, ref: ModerationTargetRef, options: { lockAttachment?: boolean; publicationId?: Id } = {}): Promise<Target> {
  if (ref.kind === 'attachment') {
    const query = ctx.tx.select().from(intranetAttachment).where(and(
      eq(intranetAttachment.organizationId, ctx.organization.id), eq(intranetAttachment.documentId, ref.id),
    )).orderBy(asc(intranetAttachment.id));
    const rows = options.lockAttachment ? await query.for('update') : await query;
    const first = rows[0];
    if (!first && !options.publicationId) throw notFound('attachment');
    const parent = await resolveTarget(ctx, first?.commentId
      ? { kind: 'comment', id: first.commentId }
      : { kind: 'publication', id: first?.publicationId ?? options.publicationId! });
    const current = rows.find(row => row.commentId !== null || row.versionId === parent.publication.publishedVersionId);
    const moderation = (await attachmentStates(ctx, [ref.id])).get(ref.id) ?? 'clear';
    return { ...parent, ref, attachment: current ?? first, attachmentPublished: current !== undefined, moderation, gone: parent.gone || !first };
  }
  if (ref.kind === 'comment') {
    const comment = await findComment(ctx, ref.id);
    const publication = await findPublicationRow(ctx, comment.publicationId);
    const space = await findSpace(ctx, publication.spaceId);
    return {
      ref,
      publication,
      space,
      comment,
      authorPersonId: comment.authorPersonId,
      moderation: comment.moderationState,
      gone: comment.deletedAt !== null || comment.erasedAt !== null,
    };
  }
  const publication = await findPublicationRow(ctx, ref.id);
  const space = await findSpace(ctx, publication.spaceId);
  const post = publication.kind === 'post' ? await postOf(ctx, publication.id) : null;
  return {
    ref,
    publication,
    space,
    comment: null,
    authorPersonId: publication.authorPersonId,
    moderation: publication.moderationState,
    gone: post !== null && (post.deletedAt !== null || post.erasedAt !== null),
  };
}

/** Whether the subject sees the target as content (its text), through the one visibility rule. */
export async function seesTarget(ctx: OperationContext, subject: Subject, target: Target): Promise<boolean> {
  const decided = await canSee(ctx, subject, target.publication, { official: true, space: target.space });
  if (!decided.visible || target.gone) return false;
  if (target.ref.kind === 'attachment' && (!target.attachmentPublished || target.moderation !== 'clear' || target.publication.withdrawnAt !== null)) return false;
  if (!target.comment) return true;
  const authorOrModerator = subject.moderator || (subject.personId !== null && subject.personId === target.comment.authorPersonId);
  return shownState({ moderation: target.comment.moderationState, deleted: false, erased: false, authorOrModerator }).text;
}

/** Sets a target's moderation state (a Publication's or a comment's), returning the state it had. */
export async function setTargetModeration(ctx: CommandContext, target: Target, state: CommentModerationState): Promise<CommentModerationState> {
  if (target.comment) {
    await ctx.tx.update(intranetComment).set({ moderationState: state, version: target.comment.version + 1 })
      .where(and(eq(intranetComment.organizationId, ctx.organization.id), eq(intranetComment.id, target.comment.id)));
  }
  else {
    await ctx.tx.update(intranetPublication).set({ moderationState: state, version: target.publication.version + 1 })
      .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, target.publication.id)));
  }
  return target.moderation;
}

/** The plain text of a target as it was last written: a comment's current revision, a Publication's published variant. */
export async function targetText(ctx: OperationContext, target: Target): Promise<string> {
  if (target.ref.kind === 'attachment') return target.attachment?.fileName ?? '';
  if (target.comment) {
    if (!target.comment.currentRevisionId) return '';
    const [revision] = await ctx.tx.select({ text: intranetCommentRevision.bodyText }).from(intranetCommentRevision)
      .where(and(eq(intranetCommentRevision.organizationId, ctx.organization.id), eq(intranetCommentRevision.id, target.comment.currentRevisionId)));
    return revision?.text ?? '';
  }
  const versionId = target.publication.publishedVersionId ?? target.publication.currentVersionId;
  if (!versionId) return '';
  const variants = (await variantsOf(ctx, [versionId])).get(versionId) ?? [];
  const first = variants[0];
  return first ? [first.title, first.bodyText].filter(Boolean).join(' — ') : '';
}
