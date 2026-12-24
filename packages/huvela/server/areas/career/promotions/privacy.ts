/**
 * Processing Registry declarations of operation group `promotions` of the `career` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { careerNominationFinding as f, careerPromotionNomination as n } from './schema';

export const privacy = [{
  activity: 'career.promotion_nominations', purposeKey: 'huvela.career_promotions.title', dataClasses: ['employment', 'performance', 'compensation'], tables: [n, f],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    const nominations = await ctx.tx.select().from(n).where(and(eq(n.organizationId, ctx.organization.id), eq(n.personId, personId)));
    const findings = await ctx.tx.select().from(f).where(and(eq(f.organizationId, ctx.organization.id), inArray(f.nominationId, nominations.map(row => row.id))));
    return { nominations, findings };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
