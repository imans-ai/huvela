/**
 * Who may read the files of a comment: the intranet's subject authorizer for `intranet_comment`. A
 * comment's files are read by whoever sees the comment's text: its Publication is visible to them
 * and the comment is neither deleted nor erased, nor held, hidden or removed unless they wrote it
 * or moderate. Its author keeps reading the files of a comment they deleted, to restore it.
 */
import { and, eq } from 'drizzle-orm';
import type { SubjectDecision } from '../../../kernel/documents';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { attachmentIsClear, attachmentStates } from '../moderation/attachment-state';
import { INTRANET_VIEW } from '../publications/kinds';
import { canSee, readerOf } from '../publications/visibility';
import { intranetComment } from './schema';
import { resolveTarget, seesTarget } from './targets';

export async function commentAttachmentAccess(ctx: OperationContext, input: { readonly subjectId: Id; readonly documentId: Id }): Promise<SubjectDecision> {
  if (!ctx.can(INTRANET_VIEW)) return 'denied';
  const [row] = await ctx.tx.select({ id: intranetComment.id }).from(intranetComment)
    .where(and(eq(intranetComment.organizationId, ctx.organization.id), eq(intranetComment.id, input.subjectId)));
  if (!row) return 'denied';
  const target = await resolveTarget(ctx, { kind: 'comment', id: row.id });
  const subject = await readerOf(ctx);
  if (!attachmentIsClear((await attachmentStates(ctx, [input.documentId])).get(input.documentId))) {
    return subject.moderator && await seesTarget(ctx, subject, target) ? 'allowed' : 'denied';
  }
  if (await seesTarget(ctx, subject, target)) return 'allowed';
  const own = subject.personId !== null && target.authorPersonId === subject.personId && target.comment?.erasedAt === null;
  if (own && (await canSee(ctx, subject, target.publication, { official: true, space: target.space })).visible) return 'allowed';
  return 'denied';
}
