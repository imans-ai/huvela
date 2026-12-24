/**
 * Processing Registry declarations of operation group `profile` of the `career` area. Spread into
 * the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { careerProfile as p, careerProfileRevision as r } from './schema';

export const privacy = [{
  activity: 'career.profile', purposeKey: 'huvela.career_profile.title', dataClasses: ['development'], tables: [p, r],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    return { profile: await ctx.tx.select().from(p).where(and(eq(p.organizationId, ctx.organization.id), eq(p.personId, personId))),
      revisions: await ctx.tx.select().from(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.personId, personId))) };
  },
  async erase(ctx, personId, { legalEntityId }) {
    const scope = and(eq(p.organizationId, ctx.organization.id), eq(p.personId, personId), eq(p.legalEntityId, legalEntityId));
    const [current] = await ctx.tx.select({ id: p.id }).from(p).where(scope).for('update');
    if (!current) return;
    await ctx.tx.delete(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.profileId, current.id)));
    await ctx.tx.delete(p).where(scope);
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
