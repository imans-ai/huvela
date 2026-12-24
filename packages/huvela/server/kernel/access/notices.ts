/**
 * What the access module tells the notifications module (ADR 0008): the Host User a Person is
 * linked to, and who reviews a break-glass. Reads only; no Permission is asked, because the callers
 * are kernel reactions running as a job.
 *
 * Reviewers of a break-glass are the users holding, now, a Grant (other than a break-glass) of the
 * administrator or the privacy officer profile, except the user who opened it.
 */
import { and, eq, gt, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import { ADMINISTRATOR_KEY } from './domain/profiles';
import { accessGrant, accessProfile, accessProfileVersion, accessSeenUser, personUserLink } from './schema';

/** The profiles whose holders review a break-glass. */
export const BREAK_GLASS_REVIEWER_PROFILES = [ADMINISTRATOR_KEY, 'privacy_officer'] as const;

/** The Host User linked to a Person now, if any. */
export async function linkedUserOf(ctx: OperationContext, personId: Id): Promise<string | null> {
  const [link] = await ctx.tx.select({ userId: personUserLink.hostUserId }).from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), eq(personUserLink.personId, personId), isNull(personUserLink.unlinkedAt)));
  return link?.userId ?? null;
}

/** The Host User linked now to each of these Persons; a Person with none is left out. */
export async function linkedUsersOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds)];
  if (ids.length === 0) return new Map();
  const links = await ctx.tx.select({ personId: personUserLink.personId, userId: personUserLink.hostUserId }).from(personUserLink)
    .where(and(eq(personUserLink.organizationId, ctx.organization.id), inArray(personUserLink.personId, ids), isNull(personUserLink.unlinkedAt)));
  return new Map(links.map(link => [link.personId, link.userId]));
}

export interface BreakGlassReview {
  readonly holderUserId: string;
  /** The holder's name as Huvela last saw it. */
  readonly holderName: string | null;
  readonly endsAt: Instant | null;
  /** The users who review it, never the holder. */
  readonly reviewerUserIds: readonly string[];
}

/** Who opened a break-glass Grant and who reviews it; `null` when it is not a break-glass Grant. */
export async function breakGlassReview(ctx: OperationContext, grantId: Id): Promise<BreakGlassReview | null> {
  const [grant] = await ctx.tx.select({ holderUserId: accessGrant.hostUserId, endsAt: accessGrant.endsAt, holderName: accessSeenUser.name })
    .from(accessGrant)
    .leftJoin(accessSeenUser, and(eq(accessSeenUser.organizationId, accessGrant.organizationId), eq(accessSeenUser.hostUserId, accessGrant.hostUserId)))
    .where(and(eq(accessGrant.organizationId, ctx.organization.id), eq(accessGrant.id, grantId), eq(accessGrant.kind, 'break_glass')));
  if (!grant) return null;
  const now = ctx.clock.now();
  const reviewers = await ctx.tx.selectDistinct({ userId: accessGrant.hostUserId }).from(accessGrant)
    .innerJoin(accessProfileVersion, and(eq(accessProfileVersion.organizationId, accessGrant.organizationId), eq(accessProfileVersion.id, accessGrant.profileVersionId)))
    .innerJoin(accessProfile, and(eq(accessProfile.organizationId, accessProfileVersion.organizationId), eq(accessProfile.id, accessProfileVersion.profileId)))
    .where(and(
      eq(accessGrant.organizationId, ctx.organization.id),
      inArray(accessProfile.key, [...BREAK_GLASS_REVIEWER_PROFILES]),
      ne(accessGrant.kind, 'break_glass'),
      ne(accessGrant.hostUserId, grant.holderUserId),
      lte(accessGrant.startsAt, now),
      or(isNull(accessGrant.endedAt), gt(accessGrant.endedAt, now)),
      or(isNull(accessGrant.endsAt), gt(accessGrant.endsAt, now)),
    ));
  return {
    holderUserId: grant.holderUserId,
    holderName: grant.holderName,
    endsAt: grant.endsAt,
    reviewerUserIds: reviewers.map(row => row.userId).sort(),
  };
}
