/**
 * Attachments and images of Publications and comments. Every attachment is a Document of type
 * `intranet_attachment` and class `internal_content` in the `documents` kernel, anchored on its
 * first Publication attachment row or its comment. The intranet's subject authorizers decide every
 * read, list and read link by the one visibility rule and, for Publications, check that the file
 * belongs to the visible version.
 *
 * - `planAttachments` checks what a save sends (images with their `display` and `thumb`
 *   renditions, PDF files, attachments kept by their Document, alternative text) before anything
 *   is stored, and says whether the list differs from the current one; `writeAttachments` stores
 *   the new files and writes the rows of the new version or the comment.
 * - `attachmentsOf` reads the rows; `attachmentViews` turns them into views with a short-lived link
 *   to the image rendition a view shows, for a whole page in one batched call of
 *   `documents.readLinks`; `attachmentLinks` serves downloads.
 * - `disposeAttachments` deletes rows and Documents on the disposal path, with their parent.
 *
 * Hidden: the Document's anchors (the Issuer's Legal Entity, else the writer's), its retention rule
 * (the parent's), the pixel and location checks, the order, the copy of kept rows.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import type { AuditChange } from '../../../kernel/audit';
import { type ReadLink, type UploadedFile, eraseAttachedDocuments, readLinks, storeDocumentFor } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { type Id, type SubjectKind, newId } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { attachmentIsClear, attachmentStates } from '../moderation/attachment-state';
import { ATTACHMENT_LIMITS, type AttachmentKind, cleanAltText, decideUpload } from './domain/attachments';
import { imageFacts, sniffKind } from './domain/images';
import { noPermission, refuse } from './errors';
import { INTRANET_VIEW, intranetToday, publicationAttachmentKind } from './kinds';
import { commentKind } from '../interactions/kinds';
import { intranetAttachment } from './schema';

export type AttachmentRow = typeof intranetAttachment.$inferSelect;

/** The Document type and Data Class of every attachment (documents). */
export const ATTACHMENT_TYPE = 'intranet_attachment';
export const ATTACHMENT_CLASS = 'internal_content';

/**
 * One attachment as a save sends it: a new file (an image with the two renditions the browser made
 * from it, or a PDF), or one of the current attachments kept, by its Document. Alternative text is
 * offered on images; on a kept attachment, absent keeps the text it had.
 */
export type AttachmentInput
  = | { readonly documentId: Id; readonly altText?: string | null }
    | { readonly file: UploadedFile; readonly display?: UploadedFile | null; readonly thumb?: UploadedFile | null; readonly altText?: string | null };

/** One attachment as a reader sees it. */
export interface AttachmentView {
  readonly id: Id;
  /** The Document holding it: what an editor sends to keep it. */
  readonly documentId: Id;
  readonly kind: AttachmentKind;
  readonly fileName: string;
  readonly mediaType: string;
  readonly sizeBytes: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly altText: string | null;
  /**
   * A short-lived link to the image the view shows (the thumbnail on a card, the display image on a
   * page); `null` for a file, and for an image the reader may no longer see.
   */
  readonly image: ReadLink | null;
}

/** What an attachment is about: a version of a Publication, or a comment. */
export type AttachmentOwner
  = | { readonly kind: 'version'; readonly publicationId: Id }
    | { readonly kind: 'comment'; readonly publicationId: Id };

/** A checked item of a save, in order. */
type PlannedItem
  = | { readonly keep: AttachmentRow; readonly altText: string | null }
    | { readonly upload: Extract<AttachmentInput, { file: UploadedFile }>; readonly kind: AttachmentKind; readonly width: number | null; readonly height: number | null; readonly altText: string | null };

export interface AttachmentPlan {
  readonly items: readonly PlannedItem[];
  /** The list differs from the current one (a file added, removed, moved, or its text changed). */
  readonly changed: boolean;
}

const decode = (file: UploadedFile | null | undefined): Uint8Array | undefined =>
  (file ? new Uint8Array(Buffer.from(file.content.replace(/\s+/g, ''), 'base64')) : undefined);

/**
 * Checks what a save sends against the current attachments, before anything is stored. `inputs`
 * absent keeps the current list as it is.
 */
export function planAttachments(input: { readonly inputs: readonly AttachmentInput[] | null | undefined; readonly current: readonly AttachmentRow[]; readonly owner: AttachmentOwner['kind'] }): AttachmentPlan {
  if (input.inputs === undefined || input.inputs === null) {
    return { items: input.current.map(row => ({ keep: row, altText: row.altText })), changed: false };
  }
  const max = input.owner === 'comment' ? ATTACHMENT_LIMITS.perComment : ATTACHMENT_LIMITS.perPublication;
  if (input.inputs.length > max) throw refuse('invalid_input', 'too_many_attachments', ['attachments'], { max });
  const kept = new Set<Id>();
  const items = input.inputs.map((item, index): PlannedItem => {
    const field = ['attachments', String(index)];
    if ('documentId' in item) {
      const row = input.current.find(candidate => candidate.documentId === item.documentId);
      if (!row || kept.has(row.documentId)) throw refuse('invalid_input', 'attachment_unknown', [...field, 'documentId']);
      kept.add(row.documentId);
      const altText = item.altText === undefined ? row.altText : cleanAltText(item.altText);
      if ((altText?.length ?? 0) > ATTACHMENT_LIMITS.altTextMax) throw refuse('invalid_input', 'alt_text_too_long', [...field, 'altText'], { max: ATTACHMENT_LIMITS.altTextMax });
      return { keep: row, altText: row.kind === 'image' ? altText : null };
    }
    const bytes = decode(item.file)!;
    const kind = sniffKind(bytes);
    const display = decode(item.display);
    const thumb = decode(item.thumb);
    const altText = cleanAltText(item.altText);
    const decided = decideUpload({
      kind,
      original: kind === null || kind === 'pdf' ? null : imageFacts(bytes),
      display: display === undefined ? undefined : imageFacts(display),
      thumb: thumb === undefined ? undefined : imageFacts(thumb),
      altText,
    });
    if ('refused' in decided) {
      throw refuse('invalid_input', `attachment_${decided.refused}`, [...field, decided.part], { file: item.file.name, max: ATTACHMENT_LIMITS.altTextMax });
    }
    return { upload: item, kind: decided.kind, width: decided.width, height: decided.height, altText: decided.kind === 'image' ? altText : null };
  });
  const same = items.length === input.current.length && items.every((item, index) => {
    const row = input.current[index];
    return 'keep' in item && row !== undefined && item.keep.documentId === row.documentId && item.altText === row.altText;
  });
  return { items, changed: !same };
}

/** The Legal Entity a Publication's or comment's files are kept under: the Issuer's, else the writer's own. */
export async function attachmentLegalEntity(ctx: OperationContext, input: { readonly issuerLegalEntityId?: Id | null; readonly personId?: Id | null }): Promise<Id> {
  if (input.issuerLegalEntityId) return input.issuerLegalEntityId;
  const personId = input.personId ?? await linkedPersonOf(ctx);
  const [own] = personId ? await relationshipFacts(ctx, { on: intranetToday(ctx), personIds: [personId] }) : [];
  if (!own) throw refuse('domain_rule_violated', 'attachment_no_legal_entity', ['attachments']);
  return own.legalEntityId;
}

/**
 * Stores the new files of a plan as Documents attached to the subject and writes the rows of the
 * version or the comment, in order. Returns the audit changes naming the rows, for the command's
 * own event (each Document records its own).
 */
export async function writeAttachments(ctx: CommandContext, input: {
  readonly plan: AttachmentPlan;
  readonly publicationId: Id;
  readonly versionId?: Id | null;
  readonly commentId?: Id | null;
  /** The record the Documents are attached to: the Publication, or the comment. */
  readonly subject: { readonly kind: SubjectKind; readonly id: Id };
  readonly legalEntityId: () => Promise<Id>;
  readonly retentionRule: string;
}): Promise<AuditChange[]> {
  if (input.plan.items.length === 0) return [];
  const uploads = input.plan.items.some(item => 'upload' in item);
  const legalEntityId = uploads ? await input.legalEntityId() : null;
  const values: (typeof intranetAttachment.$inferInsert)[] = [];
  for (const [position, item] of input.plan.items.entries()) {
    const base = { organizationId: ctx.organization.id, publicationId: input.publicationId, versionId: input.versionId ?? null, commentId: input.commentId ?? null, position };
    if ('keep' in item) {
      const row = item.keep;
      values.push({
        ...base,
        documentId: row.documentId,
        documentVersionId: row.documentVersionId,
        kind: row.kind,
        mediaType: row.mediaType,
        sizeBytes: row.sizeBytes,
        width: row.width,
        height: row.height,
        fileName: row.fileName,
        altText: item.altText,
      });
      continue;
    }
    const id = newId();
    const stored = await storeDocumentFor(ctx, {
      type: ATTACHMENT_TYPE,
      legalEntityId: legalEntityId!,
      subject: input.versionId ? { kind: publicationAttachmentKind, id } : input.subject,
      dataClass: ATTACHMENT_CLASS,
      retentionRule: input.retentionRule,
      title: item.upload.file.name,
      file: item.upload.file,
      ...(item.kind === 'image' ? { renditions: { display: item.upload.display!, thumb: item.upload.thumb! } } : {}),
    });
    const current = stored.current!;
    values.push({
      ...base,
      id,
      documentId: stored.id,
      documentVersionId: current.id,
      kind: item.kind,
      mediaType: current.mediaType,
      sizeBytes: current.sizeBytes,
      width: item.width,
      height: item.height,
      // The documents kernel can reuse an asset for identical bytes. Each attachment
      // still has the name supplied for this upload, not the asset's first filename.
      fileName: item.upload.file.name,
      altText: item.altText,
    });
  }
  const rows = await ctx.tx.insert(intranetAttachment).values(values).returning({ id: intranetAttachment.id });
  return rows.map(row => ({ table: intranetAttachment, id: row.id, fields: [intranetAttachment.documentId, intranetAttachment.position, intranetAttachment.altText] }));
}

/** The attachments of some versions or comments, in order. */
export async function attachmentsOf(ctx: OperationContext, input: { readonly versionIds?: readonly Id[]; readonly commentIds?: readonly Id[] }): Promise<AttachmentRow[]> {
  const versionIds = [...new Set(input.versionIds ?? [])];
  const commentIds = [...new Set(input.commentIds ?? [])];
  if (versionIds.length === 0 && commentIds.length === 0) return [];
  const where = versionIds.length > 0 ? inArray(intranetAttachment.versionId, versionIds) : inArray(intranetAttachment.commentId, commentIds);
  const rows = await ctx.tx.select().from(intranetAttachment)
    .where(and(eq(intranetAttachment.organizationId, ctx.organization.id), where))
    .orderBy(asc(intranetAttachment.position));
  if (versionIds.length === 0 || commentIds.length === 0) return rows;
  return [...rows, ...await attachmentsOf(ctx, { commentIds })];
}

/** The attachments of one version or comment, in order. */
export const attachmentsOfVersion = async (ctx: OperationContext, versionId: Id | null): Promise<AttachmentRow[]> =>
  (versionId === null ? [] : attachmentsOf(ctx, { versionIds: [versionId] }));

const LINK_BATCH = 100;

/** Read links for many Document versions, in batches the documents kernel takes, each checked by the subject authorizers. */
async function linksFor(ctx: OperationContext, versionIds: readonly Id[], rendition: 'original' | 'display' | 'thumb', inline: boolean): Promise<Map<Id, ReadLink>> {
  const found = new Map<Id, ReadLink>();
  const ids = [...new Set(versionIds)];
  for (let start = 0; start < ids.length; start += LINK_BATCH) {
    const links = await readLinks(ctx, { documentVersionIds: ids.slice(start, start + LINK_BATCH), rendition, inline });
    for (const [id, link] of Object.entries(links)) found.set(id as Id, link);
  }
  return found;
}

/**
 * The views of attachment rows, grouped by their version or comment, with the image rendition a
 * view shows linked in one batched call (a page of cards asks once). Files carry no link: a
 * download asks for its own (`attachmentLinks`).
 */
export async function attachmentViews(ctx: OperationContext, rows: readonly AttachmentRow[], rendition: 'display' | 'thumb'): Promise<Map<Id, AttachmentView[]>> {
  const states = await attachmentStates(ctx, rows.map(row => row.documentId));
  const visible = rows.filter(row => attachmentIsClear(states.get(row.documentId)));
  const images = visible.filter(row => row.kind === 'image');
  const links = await linksFor(ctx, images.map(row => row.documentVersionId), rendition, true);
  const grouped = new Map<Id, AttachmentView[]>();
  for (const row of visible) {
    const key = row.commentId ?? row.versionId!;
    grouped.set(key, [...(grouped.get(key) ?? []), {
      id: row.id,
      documentId: row.documentId,
      kind: row.kind,
      fileName: row.fileName,
      mediaType: row.mediaType,
      sizeBytes: row.sizeBytes,
      width: row.width,
      height: row.height,
      altText: row.altText,
      image: row.kind === 'image' ? links.get(row.documentVersionId) ?? null : null,
    }]);
  }
  return grouped;
}

export interface AttachmentLinksInput {
  readonly ids: readonly Id[];
  /** Default `original`: the file itself, to download. */
  readonly rendition?: 'original' | 'display' | 'thumb' | null;
}

/**
 * Short-lived links to some attachments (a download, or a picture opened large), by attachment id:
 * each issued through the documents kernel after the intranet's subject authorizer let the reader
 * see the Publication or comment. What the reader may not see is left out, as if it did not exist.
 */
export const attachmentLinks = defineQuery('intranet.attachmentLinks', async (ctx, input: AttachmentLinksInput): Promise<Readonly<Record<Id, ReadLink>>> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  const ids = [...new Set(input.ids)];
  if (ids.length > LINK_BATCH) throw refuse('invalid_input', 'too_many_links', ['ids'], { max: LINK_BATCH });
  if (ids.length === 0) return {};
  const rows = await ctx.tx.select().from(intranetAttachment)
    .where(and(eq(intranetAttachment.organizationId, ctx.organization.id), inArray(intranetAttachment.id, ids)));
  const rendition = input.rendition ?? 'original';
  const states = await attachmentStates(ctx, rows.map(row => row.documentId));
  const asked = rows.filter(row => attachmentIsClear(states.get(row.documentId)) && (rendition === 'original' || row.kind === 'image'));
  const links = await linksFor(ctx, asked.map(row => row.documentVersionId), rendition, rendition !== 'original');
  const answer: Record<Id, ReadLink> = {};
  for (const row of asked) {
    const link = links.get(row.documentVersionId);
    if (link) answer[row.id] = link;
  }
  return answer;
});

/** Purges only the removed Document and its copies at the end of the moderation retention clock. */
export async function disposeAttachment(ctx: OperationContext, documentId: Id): Promise<void> {
  const removed = await ctx.tx.delete(intranetAttachment).where(and(
    eq(intranetAttachment.organizationId, ctx.organization.id), eq(intranetAttachment.documentId, documentId),
  )).returning({ id: intranetAttachment.id, commentId: intranetAttachment.commentId });
  await eraseAttachedDocuments(ctx, { subjectKind: publicationAttachmentKind, subjectIds: removed.filter(row => row.commentId === null).map(row => row.id), documentIds: [documentId] });
  await eraseAttachedDocuments(ctx, { subjectKind: commentKind, subjectIds: removed.flatMap(row => row.commentId ? [row.commentId] : []), documentIds: [documentId] });
}

/**
 * Deletes the attachments of some Publications or comments, rows and Documents with their files.
 * On the disposal path only (an item clock, an erasure): the rows are immutable and the documents
 * kernel deletes attached Documents nowhere else. A Publication's ids take its versions' files; the
 * files of its comments go by the comments' ids.
 */
export async function disposeAttachments(ctx: OperationContext, input: { readonly publicationIds?: readonly Id[]; readonly commentIds?: readonly Id[] }): Promise<void> {
  const publicationIds = [...new Set(input.publicationIds ?? [])];
  const commentIds = [...new Set(input.commentIds ?? [])];
  if (publicationIds.length > 0) {
    const removed = await ctx.tx.delete(intranetAttachment).where(and(
      eq(intranetAttachment.organizationId, ctx.organization.id),
      inArray(intranetAttachment.publicationId, publicationIds),
      isNull(intranetAttachment.commentId),
    )).returning({ id: intranetAttachment.id });
    await eraseAttachedDocuments(ctx, { subjectKind: publicationAttachmentKind, subjectIds: removed.map(row => row.id) });
  }
  if (commentIds.length > 0) {
    await ctx.tx.delete(intranetAttachment).where(and(eq(intranetAttachment.organizationId, ctx.organization.id), inArray(intranetAttachment.commentId, commentIds)));
    await eraseAttachedDocuments(ctx, { subjectKind: commentKind, subjectIds: commentIds });
  }
}
