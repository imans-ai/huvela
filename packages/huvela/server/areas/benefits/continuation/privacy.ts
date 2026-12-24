/**
 * Processing Registry declarations of operation group `continuation` of the `benefits` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { benefitsContinuationOffer as c } from './schema';

export const privacy = [{
  activity: 'benefits.continuation_offers',
  purposeKey: 'huvela.benefits.privacy.continuation_offers',
  dataClasses: ['employment', 'payroll_financial'],
  tables: [c],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ endedOn: c.endedOn, state: c.state, reason: c.reason, deliveredOn: c.deliveredOn, answeredOn: c.answeredOn,
      contribution: c.contribution, contributionMonths: c.contributionMonths, modality: c.modality, coverageUntil: c.coverageUntil, deliveryReference: c.deliveryReference })
      .from(c).where(and(eq(c.organizationId, ctx.organization.id), eq(c.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
