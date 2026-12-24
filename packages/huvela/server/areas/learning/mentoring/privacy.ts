/**
 * Processing Registry declarations of operation group `mentoring` of the `learning` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq, or } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { learningMentoringProgramme as g, learningMentoringRelationship as p, learningMentoringSignup as s } from './schema';

export const privacy = [{
  activity: 'learning.mentoring', purposeKey: 'huvela.learning_mentoring.title', dataClasses: ['development'], tables: [g, p, s],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    return {
      signups: await ctx.tx.select().from(s).where(and(eq(s.organizationId, ctx.organization.id), eq(s.personId, personId))),
      relationships: await ctx.tx.select().from(p).where(and(eq(p.organizationId, ctx.organization.id), or(eq(p.mentor, personId), eq(p.mentee, personId)))),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
