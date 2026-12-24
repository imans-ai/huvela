/**
 * Processing Registry declarations of operation group `delivery` of the `learning` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { learningAssignment as a, learningEnrolment as e, learningRequest as r } from './schema';

export const deliveryActivity = 'learning.delivery';
export const privacy = [{
  activity: deliveryActivity, purposeKey: 'huvela.learning.delivery.assignments', dataClasses: ['development'],
  tables: [a, e, r], legalBasis: 'contract', retention: 'labour.records',
  async export(ctx, personId) {
    return {
      assignments: await ctx.tx.select().from(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.personId, personId))),
      enrolments: await ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.personId, personId))),
      requests: await ctx.tx.select().from(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.personId, personId))),
    };
  },
  async erase(ctx, personId, { legalEntityId }) {
    await ctx.tx.delete(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.personId, personId), eq(r.legalEntityId, legalEntityId)));
    await ctx.tx.delete(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.personId, personId), eq(e.legalEntityId, legalEntityId)));
    await ctx.tx.delete(a).where(and(eq(a.organizationId, ctx.organization.id), eq(a.personId, personId), eq(a.legalEntityId, legalEntityId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
