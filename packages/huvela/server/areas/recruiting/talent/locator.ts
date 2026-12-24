import { and, inArray, or, sql } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import { type PoolContact, contactDigests, suppressionInTenant } from './contacts';
import { contactSuppressionKind, poolMembershipKind, prospectKind } from './kinds';
import { poolInTenant } from './pool';
import { prospectInTenant } from './prospects';
import { recruitingContactSuppression as suppression, recruitingPoolMembership as pool, recruitingProspect as prospect } from './schema';

export async function locateTalent(ctx: OperationContext, contact: PoolContact) {
  const digests = contactDigests(ctx, contact);
  if (digests.length === 0) return [];
  const people = await ctx.tx.select({ id: pool.id, personId: pool.personId, legalEntityId: pool.legalEntityId }).from(pool)
    .where(and(poolInTenant(ctx), or(...digests.map(digest => sql`${digest} = any(${pool.contactDigests})`))));
  const prospects = await ctx.tx.select({ id: prospect.id, legalEntityId: prospect.legalEntityId }).from(prospect)
    .where(and(prospectInTenant(ctx), or(...digests.map(digest => sql`${digest} = any(${prospect.contactDigests})`))));
  const suppressions = await ctx.tx.select({ id: suppression.id, legalEntityId: suppression.legalEntityId }).from(suppression)
    .where(and(suppressionInTenant(ctx), inArray(suppression.digest, digests)));
  return [
    ...people.map(row => ({ ...row, kind: poolMembershipKind, reference: null })),
    ...prospects.map(row => ({ ...row, personId: null, kind: prospectKind, reference: null })),
    ...suppressions.map(row => ({ ...row, personId: null, kind: contactSuppressionKind, reference: null })),
  ];
}
