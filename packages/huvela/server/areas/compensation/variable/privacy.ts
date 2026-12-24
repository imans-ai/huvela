/**
 * Processing Registry declarations of operation group `variable` of the `compensation` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { VARIABLE_ACTIVITY } from './reads';
import { award, awardAdjustment, measureResult, natureClassification, paymentHistory, planInstrument, recovery, spotBudget, variableOverride, variablePlanVersion } from './schema';

export const privacy = [{
  activity: VARIABLE_ACTIVITY,
  purposeKey: 'huvela.compensation.variable.title',
  dataClasses: ['compensation', 'directory'],
  tables: [award, awardAdjustment, measureResult, natureClassification, paymentHistory, planInstrument, recovery, spotBudget, variableOverride, variablePlanVersion],
  legalBasis: 'contract',
  retention: 'labour.records',
  export: (ctx, personId) => ctx.tx.select({ id: award.id, amount: award.amount, currency: award.currency, nature: award.nature, delivery: award.delivery, settlement: award.settlement, paidOn: award.paidOn })
    .from(award).where(and(eq(award.organizationId, ctx.organization.id), eq(award.personId, personId), eq(award.decision, 'approved'))),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
