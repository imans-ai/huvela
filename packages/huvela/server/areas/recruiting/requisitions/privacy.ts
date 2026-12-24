/**
 * Processing Registry declarations of operation group `requisitions` of the `recruiting` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `recruiting.requisitions`: who asked for a hire, who leads it, and which relationship a
 *   replacement Slot replaces; class `employment`, basis the employment contract (planning the
 *   workforce the contract is about). No legal period is listed for it, so the pack keeps it
 *   without end until a policy exists. The export lists the requisitions a Person asked for, leads
 *   or is replaced in; the erase handler clears the Person from them at one Legal Entity (the
 *   requisition itself stays, without the name).
 */
import { and, eq, or } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { recruitingRequisition, recruitingRequisitionSlot } from './schema';

async function exportRequisitions(ctx: OperationContext, personId: Id) {
  const of = ctx.organization.id;
  const requested = await ctx.tx.select({ number: recruitingRequisition.number, title: recruitingRequisition.title, state: recruitingRequisition.state, createdAt: recruitingRequisition.createdAt })
    .from(recruitingRequisition)
    .where(and(eq(recruitingRequisition.organizationId, of), or(eq(recruitingRequisition.requesterPersonId, personId), eq(recruitingRequisition.hiringManagerPersonId, personId))));
  const replaced = await ctx.tx.select({ requisitionId: recruitingRequisitionSlot.requisitionId, state: recruitingRequisitionSlot.state })
    .from(recruitingRequisitionSlot)
    .where(and(eq(recruitingRequisitionSlot.organizationId, of), eq(recruitingRequisitionSlot.replacesPersonId, personId)));
  return { requested, replacedIn: replaced };
}

async function eraseRequisitions(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const of = ctx.organization.id;
  const inEntity = eq(recruitingRequisition.legalEntityId, scope.legalEntityId);
  await ctx.tx.update(recruitingRequisition).set({ requesterPersonId: null })
    .where(and(eq(recruitingRequisition.organizationId, of), inEntity, eq(recruitingRequisition.requesterPersonId, personId)));
  await ctx.tx.update(recruitingRequisition).set({ hiringManagerPersonId: null })
    .where(and(eq(recruitingRequisition.organizationId, of), inEntity, eq(recruitingRequisition.hiringManagerPersonId, personId)));
  await ctx.tx.update(recruitingRequisitionSlot).set({ replacesPersonId: null, replacesRelationshipId: null })
    .where(and(eq(recruitingRequisitionSlot.organizationId, of), eq(recruitingRequisitionSlot.replacesLegalEntityId, scope.legalEntityId), eq(recruitingRequisitionSlot.replacesPersonId, personId)));
}

export const privacy = [
  {
    activity: 'recruiting.requisitions',
    purposeKey: 'huvela.recruiting.requisitions.privacy.requisitions',
    dataClasses: ['employment'],
    tables: [recruitingRequisition, recruitingRequisitionSlot],
    legalBasis: 'contract',
    retention: 'recruiting.requisitions',
    async export(ctx: OperationContext, personId: Id) {
      return exportRequisitions(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseRequisitions(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
