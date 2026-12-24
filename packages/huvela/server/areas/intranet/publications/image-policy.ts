import { and, eq } from 'drizzle-orm';
import { documentKind, eraseAttachedDocuments, getDocument } from '../../../kernel/documents';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { clockedItemOf, defineItemClock, trackItem } from '../../../kernel/privacy';
import { LocalDate } from '../../../kernel/time';
import { type AttachmentPlan, attachmentsOfVersion } from './attachments';
import type { ImagePolicy, VersionRow } from './content';
import { refuse } from './errors';
import { intranetToday, publicationAttachmentKind } from './kinds';
import { intranetAttachment } from './schema';

/** An author attests that authorization exists; evidence stays editor-only. */
export interface ImageAuthorization {
  readonly reference?: string | null;
  readonly documentId?: Id | null;
}

export async function imagePolicyFor(ctx: CommandContext, input: {
  readonly showsChildren?: boolean;
  readonly showsIdentifiablePeople?: boolean;
  readonly imageAuthorization?: ImageAuthorization | null;
}, current: ImagePolicy | null, plan: AttachmentPlan): Promise<ImagePolicy> {
  const showsChildren = input.showsChildren ?? current?.showsChildren ?? false;
  const authorization = input.imageAuthorization === undefined && current?.imageAuthorized
    ? { reference: current.imageAuthorizationReference, documentId: current.imageAuthorizationDocumentId }
    : input.imageAuthorization;
  const reference = authorization?.reference?.trim() || null;
  const documentId = authorization?.documentId ?? null;
  const requiresAuthorization = input.showsIdentifiablePeople === true || showsChildren;
  if (showsChildren && !reference && !documentId) throw refuse('invalid_input', 'child_image_authorization_required', ['imageAuthorization']);
  if (requiresAuthorization && !authorization) throw refuse('invalid_input', 'image_authorization_required', ['imageAuthorization']);
  if (reference && reference.length > 500) throw refuse('invalid_input', 'image_authorization_reference_too_long', ['imageAuthorization', 'reference']);
  if (current?.showsChildren && !showsChildren && plan.items.some(item => 'keep' in item && item.keep.kind === 'image')) {
    throw refuse('invalid_input', 'remove_child_images_first', ['showsChildren']);
  }
  if (input.imageAuthorization === undefined && current?.imageAuthorized && plan.items.some(item => 'upload' in item && item.kind === 'image')) {
    throw refuse('invalid_input', 'image_authorization_required', ['imageAuthorization']);
  }
  if (documentId && documentId !== current?.imageAuthorizationDocumentId) await getDocument(ctx, { id: documentId });
  return { showsChildren, imageAuthorized: Boolean(authorization), imageAuthorizationReference: reference, imageAuthorizationDocumentId: documentId };
}

/** The clock belongs to the file, so keeping it in another revision cannot reset retention. */
export const childImageClock = defineItemClock({
  key: 'intranet.child_image_retention',
  activity: 'intranet.official_communication',
  itemKind: documentKind,
  triggers: [{ field: 'retainUntil', afterDays: 0 }],
  async dispose(ctx, { item }) {
    const removed = await ctx.tx.delete(intranetAttachment).where(and(
      eq(intranetAttachment.organizationId, ctx.organization.id),
      eq(intranetAttachment.documentId, item.id),
    )).returning({ id: intranetAttachment.id });
    await eraseAttachedDocuments(ctx, { subjectKind: publicationAttachmentKind, subjectIds: removed.map(row => row.id) });
  },
});

export async function trackChildImages(ctx: CommandContext, version: VersionRow, legalEntityId: Id | null): Promise<void> {
  const retainUntil = LocalDate.addMonths(intranetToday(ctx), 12);
  for (const row of await attachmentsOfVersion(ctx, version.id)) {
    if (row.kind !== 'image') continue;
    const item = { kind: documentKind, id: row.documentId };
    if ((await clockedItemOf(ctx, { clock: childImageClock, item })).state !== 'untracked') continue;
    await trackItem(ctx, { clock: childImageClock, item, legalEntityId, fields: { retainUntil } });
  }
}
