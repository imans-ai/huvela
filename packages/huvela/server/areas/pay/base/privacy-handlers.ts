/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, for one Legal Entity's record).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { payBase, paySchedule, paySubject } from './schema';

async function subjectIds(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: paySubject.relationshipId }).from(paySubject)
    .where(and(
      eq(paySubject.organizationId, ctx.organization.id),
      eq(paySubject.personId, personId),
      ...(legalEntityId ? [eq(paySubject.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

/** Every base pay row of the Person's relationships, superseded ones included, with the schedule's name. */
export async function exportBasePay(ctx: OperationContext, personId: Id) {
  const ids = await subjectIds(ctx, personId);
  if (ids.length === 0) return [];
  const rows = await ctx.tx.select({
    relationshipId: payBase.subjectId,
    validFrom: payBase.validFrom,
    validTo: payBase.validTo,
    amount: payBase.baseAmount,
    currency: payBase.baseCurrency,
    payUnit: payBase.payUnit,
    unitDescription: payBase.unitDescription,
    paySchedule: paySchedule.name,
    kind: payBase.kind,
    reason: payBase.reason,
    recordedAt: payBase.recordedAt,
    supersededAt: payBase.supersededAt,
    movementId: payBase.movementId,
    importRunId: payBase.importRunId,
  })
    .from(payBase)
    .innerJoin(paySchedule, and(eq(paySchedule.organizationId, payBase.organizationId), eq(paySchedule.id, payBase.payScheduleId)))
    .where(and(eq(payBase.organizationId, ctx.organization.id), inArray(payBase.subjectId, ids)))
    .orderBy(asc(payBase.subjectId), asc(payBase.recordedAt));
  return rows;
}

/** Deletes the base pay of the Person's relationships with one Legal Entity, and their subject rows. */
export async function eraseBasePay(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const ids = await subjectIds(ctx, personId, scope.legalEntityId);
  if (ids.length === 0) return;
  const of = ctx.organization.id;
  await ctx.tx.delete(payBase).where(and(eq(payBase.organizationId, of), inArray(payBase.subjectId, ids)));
  await ctx.tx.delete(paySubject).where(and(eq(paySubject.organizationId, of), inArray(paySubject.relationshipId, ids)));
}
