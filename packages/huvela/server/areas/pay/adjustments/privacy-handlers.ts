/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, for one Legal Entity's record).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { payAdjustment, payAdjustmentRow } from './schema';

/** Every row about the Person, with the adjustment it belongs to. */
export async function exportAdjustmentRows(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    adjustment: payAdjustment.title,
    effectDate: payAdjustment.effectDate,
    adjustmentState: payAdjustment.state,
    relationshipId: payAdjustmentRow.relationshipId,
    state: payAdjustmentRow.state,
    reason: payAdjustmentRow.reason,
    oldAmount: payAdjustmentRow.oldAmount,
    proposedAmount: payAdjustmentRow.proposedAmount,
    currency: payAdjustmentRow.currency,
    payUnit: payAdjustmentRow.payUnit,
    explanation: payAdjustmentRow.explanation,
    offsets: payAdjustmentRow.offsets,
    segments: payAdjustmentRow.segments,
    note: payAdjustmentRow.note,
    leaver: payAdjustmentRow.leaver,
    movementId: payAdjustmentRow.movementId,
  })
    .from(payAdjustmentRow)
    .innerJoin(payAdjustment, and(eq(payAdjustment.organizationId, payAdjustmentRow.organizationId), eq(payAdjustment.id, payAdjustmentRow.adjustmentId)))
    .where(and(eq(payAdjustmentRow.organizationId, ctx.organization.id), eq(payAdjustmentRow.personId, personId)))
    .orderBy(asc(payAdjustment.effectDate), asc(payAdjustmentRow.id));
}

/** Deletes the Person's rows in the adjustments of one Legal Entity. */
export async function eraseAdjustmentRows(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const adjustments = await ctx.tx.select({ id: payAdjustment.id }).from(payAdjustment)
    .where(and(eq(payAdjustment.organizationId, of), eq(payAdjustment.legalEntityId, scope.legalEntityId)));
  if (adjustments.length === 0) return;
  await ctx.tx.delete(payAdjustmentRow).where(and(
    eq(payAdjustmentRow.organizationId, of),
    eq(payAdjustmentRow.personId, personId),
    inArray(payAdjustmentRow.adjustmentId, adjustments.map(row => row.id)),
  ));
}
