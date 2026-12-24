/**
 * Processing Registry declarations of operation group `certifications` of the `learning` area.
 * Spread into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { learningHolding, learningRecognition, learningRetraining } from './schema';

export const privacy = [{
  activity: 'learning.certification_evidence', purposeKey: 'huvela.learning.nav.certifications', dataClasses: ['development'],
  tables: [learningHolding, learningRecognition, learningRetraining], legalBasis: 'legal_obligation', retention: 'labour.records',
  async export(ctx, personId) {
    return {
      holdings: await ctx.tx.select().from(learningHolding).where(and(eq(learningHolding.organizationId, ctx.organization.id), eq(learningHolding.personId, personId))),
      recognitions: await ctx.tx.select().from(learningRecognition).where(and(eq(learningRecognition.organizationId, ctx.organization.id), eq(learningRecognition.personId, personId))),
      retraining: await ctx.tx.select().from(learningRetraining).where(and(eq(learningRetraining.organizationId, ctx.organization.id), eq(learningRetraining.personId, personId))),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
