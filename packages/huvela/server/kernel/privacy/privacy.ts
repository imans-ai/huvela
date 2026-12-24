/**
 * The personal data the `privacy` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * Governing privacy is itself processing: the overlay names controllers and privacy officers; holds,
 * disposal batches and retention states name the Persons they concern by id, and the Host Users who
 * placed, lifted, proposed, approved or confirmed a retention period. The basis is the legal obligation to account for retention
 * and disposal (LGPD arts. 16 and 37). The pack lists no minimum for `privacy.governance`, so these
 * records are retained: they prove what was disposed of and why. No erase handler.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { disposalBatch, disposalBatchItem, legalHold, processingOverlayVersion, retentionConfirmation, retentionState, statisticsObjection } from './schema';

/** The holds naming a Person, the disposal of their records and their objections to statistics, for an access request. */
async function governanceOf(ctx: OperationContext, personId: Id): Promise<unknown> {
  const holds = await ctx.tx.select({
    placedAt: legalHold.placedAt,
    legalEntityId: legalHold.legalEntityId,
    activity: legalHold.activity,
    reason: legalHold.reason,
    liftedAt: legalHold.liftedAt,
  }).from(legalHold)
    .where(and(eq(legalHold.organizationId, ctx.organization.id), eq(legalHold.personId, personId)))
    .orderBy(asc(legalHold.placedAt));
  const disposals = await ctx.tx.select({
    activity: disposalBatchItem.activity,
    legalEntityId: disposalBatchItem.legalEntityId,
    dueOn: disposalBatchItem.dueOn,
    outcome: disposalBatchItem.outcome,
    proposedAt: disposalBatch.proposedAt,
    executedAt: disposalBatch.executedAt,
  }).from(disposalBatchItem)
    .innerJoin(disposalBatch, and(eq(disposalBatch.organizationId, disposalBatchItem.organizationId), eq(disposalBatch.id, disposalBatchItem.batchId)))
    .where(and(eq(disposalBatchItem.organizationId, ctx.organization.id), eq(disposalBatchItem.personId, personId)))
    .orderBy(asc(disposalBatch.proposedAt));
  const objections = await ctx.tx.select({ activity: statisticsObjection.activity, objectedAt: statisticsObjection.objectedAt }).from(statisticsObjection)
    .where(and(eq(statisticsObjection.organizationId, ctx.organization.id), eq(statisticsObjection.personId, personId)))
    .orderBy(asc(statisticsObjection.objectedAt));
  return { holds, disposals, objections };
}

export const privacy = [
  {
    activity: 'privacy.governance',
    purposeKey: 'huvela.privacy.privacy.governance',
    dataClasses: ['directory'],
    tables: [processingOverlayVersion, legalHold, disposalBatch, disposalBatchItem, retentionState, retentionConfirmation, statisticsObjection],
    legalBasis: 'legal_obligation',
    retention: 'privacy.governance',
    export: governanceOf,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
