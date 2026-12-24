/**
 * Processing Registry declarations of operation group `catalogue` of the `learning` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { learningInstructor, learningSessionMember } from './schema';

export const privacy = [{
  activity: 'learning.instructors', purposeKey: 'huvela.learning.privacy.instructors', dataClasses: ['development'],
  tables: [learningInstructor, learningSessionMember], legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    return {
      instructors: await ctx.tx.select().from(learningInstructor).where(and(eq(learningInstructor.organizationId, ctx.organization.id), eq(learningInstructor.personId, personId))),
      sessions: await ctx.tx.select().from(learningSessionMember).where(and(eq(learningSessionMember.organizationId, ctx.organization.id), eq(learningSessionMember.personId, personId))),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
