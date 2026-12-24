/**
 * The clinical review of an uploaded file (ADR 0152). The first staff member to
 * open an uploaded certificate says whether it carries clinical content: `confirmNonClinical` lets
 * it be treated as occupational, `flagClinical` raises its Document to `health_clinical`.
 *
 * - A person's own upload into a `health_occupational` Document leaves it `pending`
 *   (`domain/clinical.ts`); its draft cannot be issued until one of the two commands ran.
 * - `flagClinical` works on any Document not already clinical, pending or not, under
 *   `huvela.documents.manage` for its current class: the flagger may lose sight of it. Every read
 *   decides by the Document's class, so the readers are recomputed by the change itself; the
 *   requests and Acceptance Requests that copy the class follow it. Immutable Evidence that
 *   copied the class (an Acceptance, a record on behalf, a Required Signer) keeps the class it was
 *   recorded under: it holds what was accepted, never the file. A Document attached to a record
 *   whose owning module decides its reads (a subject authorizer) is refused: its class would
 *   change nothing about who reads it, and the owning module keeps clinical attachments apart.
 * - `confirmNonClinical` only while pending, under the same Permission and class. A Grant never
 *   allows a write about oneself, so a person cannot confirm their own file.
 *
 * Both are audited with the class and review state before and after.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { DataClass } from '../access';
import { recordAuditEvent } from '../audit';
import { type CommandContext, defineCommand } from '../http';
import type { Id } from '../ids';
import { CLINICAL_CLASS, type ClinicalReview, confirmable, flaggable } from './domain/clinical';
import { actorId, authorizeManage, lockDocument, refuse } from './documents';
import { documentKind } from './kinds';
import { acceptanceRequest, document, documentRequest } from './schema';
import { isDelegated } from './subjects';

type DocumentRow = typeof document.$inferSelect;

export interface ClinicalReviewInput {
  readonly documentId: Id;
}

/** What a review left: the flagger may no longer read the Document, so nothing of its content. */
export interface ClinicalReviewResult {
  readonly documentId: Id;
  readonly dataClass: DataClass;
  readonly clinicalReview: ClinicalReview | null;
  readonly version: number;
}

const anchorsOf = (row: DocumentRow) => ({ personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId });

const auditSubject = (row: DocumentRow) => ({
  kind: documentKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.employmentRelationshipId ? { employmentRelationshipId: row.employmentRelationshipId } : {}),
});

/** Locks the Document and authorises its review under `huvela.documents.manage` for its current class. */
async function reviewable(ctx: CommandContext, documentId: Id): Promise<DocumentRow> {
  const row = await lockDocument(ctx, documentId);
  if (isDelegated(row.subjectKind)) throw refuse('domain_rule_violated', 'delegated_subject', ['documentId']);
  await authorizeManage(ctx, anchorsOf(row), row.dataClass);
  ctx.expectVersion(row.version);
  return row;
}

async function review(ctx: CommandContext, row: DocumentRow, set: { dataClass?: DataClass; clinicalReview: ClinicalReview }): Promise<DocumentRow> {
  const [updated] = await ctx.tx.update(document)
    .set({ ...set, clinicalReviewedBy: actorId(ctx), clinicalReviewedAt: ctx.clock.now(), version: sql`${document.version} + 1` })
    .where(eq(document.id, row.id))
    .returning();
  return updated!;
}

const resultOf = (row: DocumentRow): ClinicalReviewResult => ({ documentId: row.id, dataClass: row.dataClass, clinicalReview: row.clinicalReview, version: row.version });

/**
 * Flags a Document's file as clinical (send the Document's version last read): its class becomes
 * `health_clinical`, so only readers holding that class see it from now on.
 */
export const flagClinical = defineCommand('documents.flagClinical', async (ctx, input: ClinicalReviewInput): Promise<ClinicalReviewResult> => {
  const row = await reviewable(ctx, input.documentId);
  const refused = flaggable(row);
  if (refused) throw refuse('domain_rule_violated', refused.refused, ['documentId']);
  const updated = await review(ctx, row, { dataClass: CLINICAL_CLASS, clinicalReview: 'flagged' });
  await ctx.tx.update(documentRequest)
    .set({ dataClass: CLINICAL_CLASS, version: sql`${documentRequest.version} + 1` })
    .where(and(eq(documentRequest.organizationId, ctx.organization.id), eq(documentRequest.documentId, row.id)));
  await ctx.tx.update(acceptanceRequest)
    .set({ dataClass: CLINICAL_CLASS, version: sql`${acceptanceRequest.version} + 1` })
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.documentId, row.id)));
  await recordAuditEvent(ctx, {
    action: 'documents.document.flagged_clinical',
    subject: auditSubject(row),
    changes: [{
      table: document,
      id: row.id,
      fields: [{ column: document.dataClass, from: row.dataClass, to: CLINICAL_CLASS }, { column: document.clinicalReview, from: row.clinicalReview, to: 'flagged' }],
    }],
  });
  return resultOf(updated);
});

/** Confirms that a pending upload has no clinical content (send the Document's version last read): its draft may then be issued. */
export const confirmNonClinical = defineCommand('documents.confirmNonClinical', async (ctx, input: ClinicalReviewInput): Promise<ClinicalReviewResult> => {
  const row = await reviewable(ctx, input.documentId);
  const refused = confirmable(row);
  if (refused) throw refuse('domain_rule_violated', refused.refused, ['documentId']);
  const updated = await review(ctx, row, { clinicalReview: 'confirmed' });
  await recordAuditEvent(ctx, {
    action: 'documents.document.confirmed_non_clinical',
    subject: auditSubject(row),
    changes: [{ table: document, id: row.id, fields: [{ column: document.clinicalReview, from: row.clinicalReview, to: 'confirmed' }] }],
  });
  return resultOf(updated);
});
