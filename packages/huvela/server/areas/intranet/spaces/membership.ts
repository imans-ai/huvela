import { and, eq, isNull } from 'drizzle-orm';
import { audienceMatches } from '../../../kernel/audience';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { intranetToday } from '../publications/kinds';
import type { intranetSpace } from './schema';
import { intranetSpaceMembership, intranetSpaceRole } from './schema';

type Space = typeof intranetSpace.$inferSelect;

export async function eligibleForCommunity(ctx: OperationContext, row: Pick<Space, 'audienceVersionId'>, personId: Id): Promise<boolean> {
  const on = intranetToday(ctx);
  const facts = await relationshipFacts(ctx, { on, personIds: [personId] });
  if (!facts.some(fact => ['employee', 'intern', 'officer'].includes(fact.kind))) return false;
  return row.audienceVersionId === null || await audienceMatches(ctx, { version: row.audienceVersionId, on, personId });
}

export function membershipKey(ctx: OperationContext, spaceId: Id, personId: Id) {
  return and(eq(intranetSpaceMembership.organizationId, ctx.organization.id), eq(intranetSpaceMembership.spaceId, spaceId), eq(intranetSpaceMembership.personId, personId));
}

export async function membershipOf(ctx: OperationContext, spaceId: Id, personId: Id) {
  const [membership] = await ctx.tx.select().from(intranetSpaceMembership).where(membershipKey(ctx, spaceId, personId));
  return membership ?? null;
}

export function currentRoles(ctx: OperationContext, spaceId: Id) {
  return and(eq(intranetSpaceRole.organizationId, ctx.organization.id), eq(intranetSpaceRole.spaceId, spaceId), isNull(intranetSpaceRole.endedAt));
}

export async function communityRoles(ctx: OperationContext, row: Space) {
  const roles = await ctx.tx.select().from(intranetSpaceRole).where(currentRoles(ctx, row.id));
  const eligible = await Promise.all(roles.map(({ personId }) => eligibleForCommunity(ctx, row, personId)));
  return roles.filter((_, index) => eligible[index]);
}
