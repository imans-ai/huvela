/**
 * Deleting Documents whole, on the privacy module's disposal path only (ADR 0011): the rows that
 * refer to their versions (Acceptances, paper records made on someone's behalf, Required Signers,
 * requests for a signature, the record of a generation), the renditions, the versions, the
 * Documents, and the stored files once the transaction commits.
 *
 * Two callers: this module's own erase handler (a Person's Documents under a Legal Entity) and
 * `eraseAttachedDocuments`, for a module whose records carry files under a retention rule of their
 * own (the medical certificate files of time off, which follow `time-off.certificates`, disposed of
 * with the Absence they justify). Outside a disposal the call is refused: nothing else deletes a
 * Document.
 */
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { type CommandContext, type OperationContext, afterCommit } from '../http';
import type { Id, SubjectKind } from '../ids';
import {
  acceptance, acceptanceOnBehalf, acceptanceRequest, document, documentGeneration, documentRendition, documentSigner, documentVersion,
} from './schema';

/** Deletes the Documents `ids` and everything that refers to them (the caller is the disposal path). */
export async function eraseDocumentRows(ctx: OperationContext, ids: readonly Id[]): Promise<void> {
  const organizationId = ctx.organization.id;
  if (ids.length === 0) return;
  const list = [...ids];
  // What refers to the versions goes first: Acceptances of them, the paper records made on someone's
  // behalf of them or from them (a scanned copy is one of these Documents), their Required Signers,
  // and the record of their generation.
  const paper = await ctx.tx.select({ id: acceptanceOnBehalf.id }).from(acceptanceOnBehalf)
    .where(and(eq(acceptanceOnBehalf.organizationId, organizationId), or(inArray(acceptanceOnBehalf.documentId, list), inArray(acceptanceOnBehalf.signedDocumentId, list))));
  const paperIds = paper.map(row => row.id);
  await ctx.tx.delete(acceptance).where(and(eq(acceptance.organizationId, organizationId), inArray(acceptance.documentId, list)));
  if (paperIds.length > 0) {
    await ctx.tx.delete(acceptance).where(and(eq(acceptance.organizationId, organizationId), inArray(acceptance.onBehalfId, paperIds)));
    await ctx.tx.delete(acceptanceOnBehalf).where(and(eq(acceptanceOnBehalf.organizationId, organizationId), inArray(acceptanceOnBehalf.id, paperIds)));
  }
  await ctx.tx.delete(documentSigner).where(and(eq(documentSigner.organizationId, organizationId), inArray(documentSigner.documentId, list)));
  await ctx.tx.delete(acceptanceRequest).where(and(eq(acceptanceRequest.organizationId, organizationId), inArray(acceptanceRequest.documentId, list)));
  await ctx.tx.delete(documentGeneration).where(and(eq(documentGeneration.organizationId, organizationId), inArray(documentGeneration.documentId, list)));
  const renditions = await ctx.tx.delete(documentRendition)
    .where(and(eq(documentRendition.organizationId, organizationId), inArray(documentRendition.documentId, list)))
    .returning({ storageKey: documentRendition.storageKey });
  const versions = await ctx.tx.delete(documentVersion)
    .where(and(eq(documentVersion.organizationId, organizationId), inArray(documentVersion.documentId, list)))
    .returning({ storageKey: documentVersion.storageKey });
  await ctx.tx.delete(document).where(and(eq(document.organizationId, organizationId), inArray(document.id, list)));
  const removeFiles = async () => {
    for (const stored of [...renditions, ...versions]) await ctx.storage.delete(stored.storageKey);
  };
  // The files go once the rows are gone for good; a disposal that rolls back keeps both.
  if (typeof (ctx as Partial<CommandContext>).expectVersion === 'function') afterCommit(ctx as CommandContext, removeFiles);
  else await removeFiles();
}

/**
 * Deletes the Documents attached to some records of one subject kind (`storeAttachedDocument`),
 * for the module that owns the kind, from its erase handler. Refused outside the privacy module's
 * disposal (the exemption it sets for the transaction), so that no other path deletes a Document.
 */
export async function eraseAttachedDocuments(ctx: OperationContext, input: { readonly subjectKind: SubjectKind; readonly subjectIds: readonly Id[]; readonly documentIds?: readonly Id[] }): Promise<void> {
  if (input.subjectIds.length === 0 || input.documentIds?.length === 0) return;
  const result = await ctx.tx.execute(sql`select current_setting('huvela.disposal_organization', true) as "organization"`);
  const [setting] = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { organization: string | null }[];
  if (setting?.organization !== ctx.organization.id) throw new Error('documents: attached Documents are deleted only on the disposal path');
  const rows = await ctx.tx.select({ id: document.id }).from(document).where(and(
    eq(document.organizationId, ctx.organization.id),
    eq(document.subjectKind, input.subjectKind),
    inArray(document.subjectId, [...input.subjectIds]),
    input.documentIds ? inArray(document.id, [...input.documentIds]) : undefined,
  ));
  await eraseDocumentRows(ctx, rows.map(row => row.id));
}
