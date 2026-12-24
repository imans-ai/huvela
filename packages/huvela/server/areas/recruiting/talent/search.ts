import { and, asc, eq, getTableColumns, gt, inArray, sql } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { groupErrors } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import { type PoolContact, contactDigests, normalizePoolContact, notSuppressed, suppressionInTenant } from './contacts';
import { TALENT_SEARCH, contactSuppressionKind, poolMembershipKind, prospectKind } from './kinds';
import { excludeOwnMemberships, visibleMemberships } from './pool';
import { prospectInTenant } from './prospects';
import { recruitingContactSuppression as suppression, recruitingPoolMembership as pool, recruitingProspect as prospect, recruitingTalentProfile as profile } from './schema';

interface PoolFilter { legalEntityId?: Id; personId?: Id }

async function memberships(ctx: OperationContext, input: PoolFilter, active: boolean) {
  const notMine = await excludeOwnMemberships(ctx);
  const rows = await readWithAccess(ctx, {
    capability: TALENT_SEARCH, subjectKind: poolMembershipKind,
    subject: { person: pool.personId, legalEntity: pool.legalEntityId }, tables: [pool, profile],
    fields: { nameVisible: ['personal_identity'] },
    query: async ({ where, select }) => ctx.tx.select({
      id: pool.id, personId: pool.personId, legalEntityId: pool.legalEntityId, state: pool.state, expiresOn: pool.expiresOn,
      textVersionId: pool.textVersionId, evidenceDocumentId: pool.evidenceDocumentId, reviewOn: pool.reviewOn,
      version: pool.version, headline: profile.headline, tags: profile.tags, nameVisible: sql<boolean>`true`, ...select,
    }).from(pool).leftJoin(profile, and(eq(profile.organizationId, pool.organizationId), eq(profile.personId, pool.personId)))
      .where(and(visibleMemberships(ctx), notMine, where, active ? eq(pool.state, 'active') : undefined,
        input.legalEntityId ? eq(pool.legalEntityId, input.legalEntityId) : undefined,
        input.personId ? eq(pool.personId, input.personId) : undefined,
      )).orderBy(asc(pool.createdAt), asc(pool.id)),
  });
  const names = await people(ctx).displayNames(ctx, { personIds: rows.flatMap(row => row.personId && row.nameVisible ? [row.personId] : []), purpose: 'everyday' });
  return rows.flatMap(row => row.personId && row.state && row.legalEntityId && row.version
    ? [{
        id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, state: row.state, version: row.version,
        name: row.nameVisible ? names.get(row.personId) ?? null : null, headline: row.headline ?? null, tags: row.tags ?? [],
        expiresOn: row.expiresOn ?? null, textVersionId: row.textVersionId ?? null, evidenceDocumentId: row.evidenceDocumentId ?? null,
        consentMeans: row.textVersionId ? 'recorded_by_staff' as const : null,
        renewalDue: row.reviewOn ? row.reviewOn <= recruitingToday(ctx) : false,
      }]
    : []);
}

export type TalentSearchRow = Awaited<ReturnType<typeof memberships>>[number];

export const searchTalent = defineQuery('recruiting.searchTalent', async (ctx, input: PoolFilter & { search?: string; tag?: string }) => {
  if (!ctx.can(TALENT_SEARCH)) throw groupErrors('talent').noPermission(TALENT_SEARCH);
  const words = input.search?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  return (await memberships(ctx, input, true)).filter((row) => {
    const text = [row.name, row.headline, ...row.tags].join(' ').toLowerCase();
    return (!input.tag || row.tags.includes(input.tag)) && words.every(word => text.includes(word));
  }).slice(0, 100);
});

export const poolReview = defineQuery('recruiting.poolReview', async (ctx, input: { legalEntityId?: Id; contact?: PoolContact }) => {
  if (!ctx.can(TALENT_SEARCH)) throw groupErrors('talent').noPermission(TALENT_SEARCH);
  const prospects = await readWithAccess(ctx, {
    capability: TALENT_SEARCH, subjectKind: prospectKind,
    // A contact-only Prospect has no Person or derived involvement. Grants may cover its Legal Entity.
    subject: { person: prospect.id, legalEntity: prospect.legalEntityId }, tables: prospect,
    query: async ({ where, select }) => ctx.tx.select({ ...getTableColumns(prospect), ...select }).from(prospect).where(and(
      where, prospectInTenant(ctx), input.legalEntityId ? eq(prospect.legalEntityId, input.legalEntityId) : undefined,
      gt(sql`coalesce(${prospect.silenceDueOn}, ${prospect.noticeDueOn})`, recruitingToday(ctx)), notSuppressed(ctx, prospect.contactDigests),
    )).orderBy(asc(prospect.createdAt), asc(prospect.id)).limit(100),
  });
  const digests = input.contact ? contactDigests(ctx, normalizePoolContact(input.contact)) : [];
  const suppressed = digests.length === 0
    ? []
    : await readWithAccess(ctx, {
        capability: TALENT_SEARCH, subjectKind: contactSuppressionKind,
        subject: { person: suppression.id, legalEntity: suppression.legalEntityId }, tables: suppression,
        query: async ({ where, select }) => ctx.tx.select({ id: suppression.id, reason: suppression.reason, reviewOn: suppression.reviewOn, ...select })
          .from(suppression).where(and(where, suppressionInTenant(ctx), inArray(suppression.digest, digests))),
      });
  return {
    memberships: (await memberships(ctx, input, false)).slice(0, 100),
    prospects: prospects.flatMap(row => row.origin && row.noticeDueOn && row.legalEntityId && row.version
      ? [{
          id: row.id, legalEntityId: row.legalEntityId, name: row.name ?? null, email: row.email ?? null, phone: row.phone ?? null,
          origin: row.origin, noticeDueOn: row.noticeDueOn, noticeSentOn: row.noticeSentOn ?? null, noticeVersionId: row.noticeVersionId ?? null,
          silenceDueOn: row.silenceDueOn ?? null, version: row.version,
        }]
      : []),
    suppressions: suppressed.flatMap(row => row.reason && row.reviewOn ? [{ reason: row.reason, reviewOn: row.reviewOn }] : []),
  };
});

export async function poolProfileAccess(ctx: OperationContext, personId: Id) {
  if (!ctx.can(TALENT_SEARCH)) return false;
  return (await memberships(ctx, { personId }, true)).length > 0;
}
