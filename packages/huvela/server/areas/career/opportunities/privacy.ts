/**
 * Processing Registry declarations of operation group `opportunities` of the `career` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { careerInterestExpression as e, careerOpportunity as o, careerParticipation as p } from './schema';

export const privacy = [{
  activity: 'career.opportunities', purposeKey: 'huvela.career_opportunities.title', dataClasses: ['development'], tables: [o, e, p],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    return {
      expressions: await ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.personId, personId))),
      participations: await ctx.tx.select().from(p).where(and(eq(p.organizationId, ctx.organization.id), eq(p.personId, personId))),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
