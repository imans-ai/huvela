/**
 * Processing Registry declarations of operation group `intake` of the `recruiting` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq, or } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { recruitingIntake as table } from './schema';

export const privacy = [{
  activity: 'recruiting.intake',
  purposeKey: 'huvela.recruiting.intake.privacy',
  dataClasses: ['recruitment'],
  tables: [table],
  legalBasis: 'contract',
  retention: 'recruiting.intake',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ id: table.id, channel: table.channel, state: table.state, receivedAt: table.createdAt })
      .from(table).where(and(eq(table.organizationId, ctx.organization.id), or(eq(table.referrerId, personId), eq(table.personId, personId))));
  },
  async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
    const tenant = and(eq(table.organizationId, ctx.organization.id), eq(table.legalEntityId, scope.legalEntityId));
    await ctx.tx.update(table).set({ referrerId: null }).where(and(tenant, eq(table.referrerId, personId)));
    await ctx.tx.update(table).set({ personId: null, candidacyId: null }).where(and(tenant, eq(table.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
