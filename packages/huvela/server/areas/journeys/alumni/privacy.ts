/**
 * Processing Registry declarations of operation group `alumni` of the `journeys` area. Spread into
 * the area's `privacy.ts`.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { journeysAlumniMembership as memberships } from './schema';

async function ownMemberships(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({ email: memberships.email, phone: memberships.phone, interests: memberships.interests, state: memberships.state, expiresOn: memberships.expiresOn })
    .from(memberships).where(and(eq(memberships.organizationId, ctx.organization.id), eq(memberships.personId, personId), eq(memberships.state, 'active')));
}

async function erase(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.update(memberships).set({
    state: 'withdrawn', email: null, phone: null, interests: null, disposedAt: ctx.clock.now(), version: sql`${memberships.version} + 1`,
  }).where(and(
    eq(memberships.organizationId, ctx.organization.id), eq(memberships.personId, personId), eq(memberships.state, 'active'),
    scope.legalEntityId ? eq(memberships.legalEntityId, scope.legalEntityId) : undefined,
  ));
}

export const privacy = [{
  activity: 'journeys.alumni_membership', purposeKey: 'huvela.journeys.alumni.permission', legalBasis: 'consent',
  retention: 'labour.records', dataClasses: ['personal_identity'], tables: [memberships], export: ownMemberships, erase,
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
