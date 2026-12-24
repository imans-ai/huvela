/**
 * Processing Registry declarations of operation group `conversations` of the `career` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { careerConversation as c, careerConversationNote as n } from './schema';

export const privacy = [{
  activity: 'career.conversations', purposeKey: 'huvela.career_conversations.title', dataClasses: ['development'], tables: [c, n],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    return {
      conversations: await ctx.tx.select().from(c).where(and(eq(c.organizationId, ctx.organization.id), or(eq(c.personId, personId), eq(c.counterpartId, personId)))),
      notes: await ctx.tx.select().from(n).where(and(eq(n.organizationId, ctx.organization.id), eq(n.authorId, personId))),
    };
  },
  async erase(ctx, personId, { legalEntityId }) {
    const entity = and(eq(c.organizationId, ctx.organization.id), eq(c.legalEntityId, legalEntityId));
    const authored = ctx.tx.select({ id: c.id }).from(c).where(entity);
    await ctx.tx.delete(n).where(and(eq(n.organizationId, ctx.organization.id), eq(n.authorId, personId), inArray(n.conversationId, authored)));
    await ctx.tx.delete(c).where(and(entity, eq(c.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
