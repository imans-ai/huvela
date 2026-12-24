/**
 * Processing Registry declarations of operation group `openings` of the `recruiting` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `recruiting.hiring_teams`: who works on which selection, in which role and over which days;
 *   class `employment`, basis the employment contract (the work the member is assigned). The pack
 *   lists no legal period for it, so it is kept without end until a policy exists. The export lists
 *   a Person's memberships; the erase handler removes them from the Openings of one Legal Entity.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { recruitingOpening, recruitingOpeningMember } from './schema';

async function exportMemberships(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    opening: recruitingOpening.number,
    title: recruitingOpening.title,
    role: recruitingOpeningMember.role,
    lead: recruitingOpeningMember.lead,
    validFrom: recruitingOpeningMember.validFrom,
    validTo: recruitingOpeningMember.validTo,
  }).from(recruitingOpeningMember)
    .innerJoin(recruitingOpening, and(eq(recruitingOpening.organizationId, recruitingOpeningMember.organizationId), eq(recruitingOpening.id, recruitingOpeningMember.openingId)))
    .where(and(eq(recruitingOpeningMember.organizationId, ctx.organization.id), eq(recruitingOpeningMember.personId, personId)));
}

async function eraseMemberships(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const openings = await ctx.tx.select({ id: recruitingOpening.id }).from(recruitingOpening)
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), eq(recruitingOpening.legalEntityId, scope.legalEntityId)));
  if (openings.length === 0) return;
  await ctx.tx.delete(recruitingOpeningMember).where(and(
    eq(recruitingOpeningMember.organizationId, ctx.organization.id),
    eq(recruitingOpeningMember.personId, personId),
    inArray(recruitingOpeningMember.openingId, openings.map(row => row.id)),
  ));
}

export const privacy = [
  {
    activity: 'recruiting.hiring_teams',
    purposeKey: 'huvela.recruiting.openings.privacy.hiring_teams',
    dataClasses: ['employment'],
    tables: [recruitingOpeningMember],
    legalBasis: 'contract',
    retention: 'recruiting.hiring_teams',
    async export(ctx: OperationContext, personId: Id) {
      return exportMemberships(ctx, personId);
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseMemberships(ctx, personId, scope);
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
