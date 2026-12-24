/**
 * A file attached to a record whose owning module decides who reads it (a subject kind with a
 * subject authorizer, `subjects.ts`): the medical certificate file of time off. The owning module
 * stores it inside its own command, after its own rule allowed the write, the same way its
 * authorizer decides every read. The kernel does not ask `huvela.documents.manage`: holding that
 * Permission over a class says nothing about a record the module keeps apart.
 *
 * The Data Class follows the type and is never chosen by the caller: a type with a fixed class
 * (`TYPE_CLASSES`, `sick_note` is `health_clinical`) takes it; any other type is refused. The
 * Document is issued at once (the owning module reviews the record, not the file) and audited as
 * stored, by its Person when `byOwner`.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../http';
import type { Id, SubjectKind } from '../ids';
import { activeOnly } from '../privacy';
import { type Anchors, DOCUMENT_ACTIVITY, auditStored, checkType, createDocument, refuse } from './documents';
import { RENDITION_TYPES, TYPE_CLASSES } from './domain/renditions';
import { document, documentVersion } from './schema';
import type { DocumentFile } from './storage';
import { isDelegated, readDelegated } from './subjects';

export interface AttachedDocumentInput {
  /** A document type with a fixed Data Class. */
  readonly type: string;
  /** The owning record; its kind has a subject authorizer. */
  readonly subject: { readonly kind: string; readonly id: Id };
  readonly anchors: Anchors;
  readonly file: DocumentFile;
  /** Default `labour.records`. */
  readonly retentionRule?: string | null;
  /** Stored by the Person it is about. */
  readonly byOwner?: boolean;
}

/** Stores a file attached to a record of a delegated subject kind, for its owning module. Returns the Document and its version. */
export async function storeAttachedDocument(ctx: CommandContext, input: AttachedDocumentInput): Promise<{ readonly documentId: Id; readonly versionId: Id }> {
  if (!isDelegated(input.subject.kind)) throw refuse('invalid_input', 'subject_not_delegated', ['subject']);
  const dataClass = TYPE_CLASSES[input.type];
  if (dataClass === undefined) throw refuse('invalid_input', 'type_class_required', ['type'], { type: input.type });
  await checkType(ctx, { type: input.type, legalEntityId: input.anchors.legalEntityId });
  const created = await createDocument(ctx, {
    type: input.type,
    anchors: input.anchors,
    subject: input.subject,
    dataClass,
    retentionRule: input.retentionRule ?? null,
    file: input.file,
    issue: true,
    byOwner: input.byOwner ?? false,
  });
  await auditStored(ctx, created, { byOwner: input.byOwner ?? false });
  return { documentId: created.document.id, versionId: created.version.id };
}

/** For an owning module projecting its already-authorized records. Does not grant access to bytes. */
export async function issuedAttachedImages(ctx: OperationContext, input: { kind: SubjectKind; type: string; documentIds: readonly Id[] }) {
  if (!isDelegated(input.kind) || input.documentIds.length === 0) return [];
  return ctx.tx.select({ documentId: document.id, subjectId: document.subjectId, versionId: documentVersion.id })
    .from(document)
    .innerJoin(documentVersion, and(eq(documentVersion.organizationId, document.organizationId), eq(documentVersion.documentId, document.id), eq(documentVersion.id, document.currentVersionId)))
    .where(and(
      eq(document.organizationId, ctx.organization.id), eq(document.subjectKind, input.kind), eq(document.typeCode, input.type),
      inArray(document.id, input.documentIds), eq(document.state, 'issued'), eq(documentVersion.state, 'issued'),
      eq(documentVersion.writeOnly, false), inArray(documentVersion.mediaType, RENDITION_TYPES),
      activeOnly(ctx, { activity: DOCUMENT_ACTIVITY, person: document.personId, legalEntity: document.legalEntityId }),
    ));
}

/** Streams only the current inline image, and only after the subject authorizer and retention check. */
export async function readAttachedImage(ctx: OperationContext, input: { kind: SubjectKind; type: string; documentId: Id }) {
  const [allowed] = await readDelegated(ctx, {
    where: and(eq(document.id, input.documentId), eq(document.subjectKind, input.kind), eq(document.typeCode, input.type),
      activeOnly(ctx, { activity: DOCUMENT_ACTIVITY, person: document.personId, legalEntity: document.legalEntityId })),
    action: 'download',
  });
  if (!allowed || allowed.state !== 'issued' || !allowed.currentVersionId) return null;
  const [version] = await ctx.tx.select({ storageKey: documentVersion.storageKey, mediaType: documentVersion.mediaType }).from(documentVersion)
    .where(and(eq(documentVersion.organizationId, ctx.organization.id), eq(documentVersion.documentId, allowed.id), eq(documentVersion.id, allowed.currentVersionId),
      eq(documentVersion.state, 'issued'), eq(documentVersion.writeOnly, false), inArray(documentVersion.mediaType, RENDITION_TYPES)));
  if (!version) return null;
  const object = await ctx.storage.read(version.storageKey);
  return object ? { mediaType: version.mediaType, stream: object.stream } : null;
}
