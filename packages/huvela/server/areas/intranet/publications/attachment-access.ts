/**
 * Who may read the files of a Publication: the intranet's Document subject authorizers, consulted
 * on every read, listing and signed-link request.
 *
 * Publication attachments use a finer Document subject because a visible Publication may have an
 * unpublished revision. Ordinary readers can only open files belonging to the published revision.
 */
import { and, eq } from 'drizzle-orm';
import type { SubjectDecision } from '../../../kernel/documents';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { attachmentIsClear, attachmentStates } from '../moderation/attachment-state';
import { findSpace } from '../spaces/spaces';
import { authorityOver } from './announcements';
import { findIssuer } from './issuers';
import { INTRANET_ANNOUNCE, INTRANET_POST, INTRANET_VIEW } from './kinds';
import { intranetAttachment, intranetPublication } from './schema';
import { canSee, readerOf } from './visibility';

export async function publicationAttachmentAccess(ctx: OperationContext, input: { readonly subjectId: Id }): Promise<SubjectDecision> {
  if (!ctx.can(INTRANET_VIEW)) return 'denied';
  const [row] = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, input.subjectId)));
  if (!row || row.withdrawnAt !== null) return 'denied';
  return (await canSee(ctx, await readerOf(ctx), row, { official: true })).visible ? 'allowed' : 'denied';
}

export async function publicationAttachmentDocumentAccess(ctx: OperationContext, input: { readonly subjectId: Id }): Promise<SubjectDecision> {
  if (!ctx.can(INTRANET_VIEW)) return 'denied';
  const [anchor] = await ctx.tx.select().from(intranetAttachment)
    .where(and(eq(intranetAttachment.organizationId, ctx.organization.id), eq(intranetAttachment.id, input.subjectId)));
  if (!anchor || anchor.versionId === null) return 'denied';
  const [row] = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, anchor.publicationId)));
  if (!row || row.withdrawnAt !== null) return 'denied';
  const belongsTo = async (versionId: Id | null): Promise<boolean> => {
    if (versionId === null) return false;
    const [attachment] = await ctx.tx.select({ id: intranetAttachment.id }).from(intranetAttachment).where(and(
      eq(intranetAttachment.organizationId, ctx.organization.id),
      eq(intranetAttachment.versionId, versionId),
      eq(intranetAttachment.documentId, anchor.documentId),
    )).limit(1);
    return attachment !== undefined;
  };
  const subject = await readerOf(ctx);
  const visible = await canSee(ctx, subject, row, { official: true });
  if (!attachmentIsClear((await attachmentStates(ctx, [anchor.documentId])).get(anchor.documentId))) {
    return subject.moderator && visible.visible && await belongsTo(row.publishedVersionId) ? 'allowed' : 'denied';
  }
  if (visible.visible && await belongsTo(row.publishedVersionId)) return 'allowed';
  if (subject.viewer.stage === 'former' || subject.viewer.stage === 'pre_hire' || row.kind !== 'announcement'
    || row.issuerId === null || (!ctx.can(INTRANET_ANNOUNCE) && !ctx.can(INTRANET_POST))
    || !await belongsTo(row.currentVersionId)) return 'denied';
  const authority = await authorityOver(ctx, await findSpace(ctx, row.spaceId), await findIssuer(ctx, row.issuerId));
  return authority === null ? 'denied' : 'allowed';
}
