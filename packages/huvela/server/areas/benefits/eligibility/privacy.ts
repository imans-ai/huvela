/**
 * Processing Registry declarations of operation group `eligibility` of the `benefits` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { benefitsEligibilityException as exception } from './schema';

export const privacy = [{
  activity: 'benefits.eligibility_exceptions',
  purposeKey: 'huvela.benefits.privacy.eligibility_exceptions',
  dataClasses: ['employment'],
  tables: [exception],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ planId: exception.planId, from: exception.from, until: exception.until, decision: exception.decision, reason: exception.reason })
      .from(exception).where(and(eq(exception.organizationId, ctx.organization.id), eq(exception.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
