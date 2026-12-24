/**
 * Processing Registry declarations of operation group `hiring` of the `journeys` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `journeys.hiring_cases`: Hiring Cases, the state of their Collection Sections with the values
 *   sent while they wait for review, and the documents of the Hiring Document Kit (classes
 *   `employment` and `personal_identity`; basis the steps prior to a contract, which the registry
 *   records as the contract). Kept with the personnel record under the pack's `labour.records` rule;
 *   a cancelled case follows the people area's cancelled pre-hire (restricted, proposed for
 *   disposal). The log's 90 days for unsubmitted drafts is pending validation: an accepted section's
 *   values are cleared at acceptance and a cancelled case's at cancellation. The export returns the
 *   Person's cases with their sections' states, the reasons for returns and the values still
 *   waiting, and the kit's documents by id, without who reviewed them; the erase handler removes
 *   the cases of the Person with one Legal Entity (and a case never drafted, which has none).
 */
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { journeysCollectionSection, journeysHiringCase, journeysKitDocument } from './schema';

async function casesOf(ctx: OperationContext, personId: Id, legalEntityId?: Id) {
  return ctx.tx.select().from(journeysHiringCase)
    .where(and(
      eq(journeysHiringCase.organizationId, ctx.organization.id),
      eq(journeysHiringCase.personId, personId),
      ...(legalEntityId ? [or(eq(journeysHiringCase.legalEntityId, legalEntityId), isNull(journeysHiringCase.legalEntityId))] : []),
    ));
}

async function exportCases(ctx: OperationContext, personId: Id) {
  const rows = await casesOf(ctx, personId);
  const ids = rows.map(row => row.id);
  const sections = ids.length === 0 ? [] : await ctx.tx.select().from(journeysCollectionSection).where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), inArray(journeysCollectionSection.caseId, ids)));
  const kit = ids.length === 0 ? [] : await ctx.tx.select().from(journeysKitDocument).where(and(eq(journeysKitDocument.organizationId, ctx.organization.id), inArray(journeysKitDocument.caseId, ids)));
  return rows.map(row => ({
    id: row.id,
    relationshipId: row.relationshipId,
    source: row.source,
    state: row.state,
    formalizedAt: row.formalizedAt,
    cancelledAt: row.cancelledAt,
    sections: sections.filter(item => item.caseId === row.id).map(item => ({ section: item.sectionKey, state: item.state, enteredBy: item.enteredBy, returnReason: item.returnReason, values: item.draft })),
    kit: kit.filter(item => item.caseId === row.id).map(item => ({ item: item.itemKey, documentId: item.documentId, state: item.state, signedOn: item.signedOn })),
  }));
}

async function eraseCases(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const ids = (await casesOf(ctx, personId, scope.legalEntityId)).map(row => row.id);
  if (ids.length === 0) return;
  await ctx.tx.delete(journeysCollectionSection).where(and(eq(journeysCollectionSection.organizationId, of), inArray(journeysCollectionSection.caseId, ids)));
  await ctx.tx.delete(journeysKitDocument).where(and(eq(journeysKitDocument.organizationId, of), inArray(journeysKitDocument.caseId, ids)));
  await ctx.tx.delete(journeysHiringCase).where(and(eq(journeysHiringCase.organizationId, of), inArray(journeysHiringCase.id, ids)));
}

export const privacy = [
  {
    activity: 'journeys.hiring_cases',
    purposeKey: 'huvela.journeys.hiring.privacy.hiring_cases',
    dataClasses: ['employment', 'personal_identity'],
    tables: [journeysHiringCase, journeysCollectionSection, journeysKitDocument],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportCases,
    erase: eraseCases,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
