/**
 * Processing Registry declarations of operation group `talent` of the `recruiting` area (ADR 0072).
 * Spread into the area's `privacy.ts`.
 *
 * - `recruiting.pool`: the Talent Profile (headline, summary, experience, education, languages,
 *   links, preferences, tags, the current CV), class `recruitment`. The profile belongs to the
 *   talent pool's activity, whose basis is the candidate's consent; without that consent, a profile
 *   exists only for the Candidacies it serves. The export lists
 *   the profile; the erase handler removes it once no Candidacy of the Person at another Legal
 *   Entity still needs it.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import { eraseAttachedDocuments } from '../../../kernel/documents';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { recruitingCandidacy } from '../candidacies/schema';
import { POOL_ACTIVITY, PROSPECT_ACTIVITY, SUPPRESSION_ACTIVITY, poolMembershipKind, talentProfileKind } from './kinds';
import { recruitingContactSuppression, recruitingPoolMembership, recruitingProspect, recruitingTalentProfile } from './schema';

async function exportProfile(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    headline: recruitingTalentProfile.headline,
    summary: recruitingTalentProfile.summary,
    experience: recruitingTalentProfile.experience,
    education: recruitingTalentProfile.education,
    languages: recruitingTalentProfile.languages,
    links: recruitingTalentProfile.links,
    preferences: recruitingTalentProfile.preferences,
    tags: recruitingTalentProfile.tags,
    cvDocumentId: recruitingTalentProfile.cvDocumentId,
  }).from(recruitingTalentProfile)
    .where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), eq(recruitingTalentProfile.personId, personId)));
}

async function eraseProfile(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  if (scope.instance && scope.instance.kind !== poolMembershipKind) return;
  const pool = recruitingPoolMembership;
  const removed = await ctx.tx.delete(pool).where(and(
    eq(pool.organizationId, ctx.organization.id), eq(pool.personId, personId), eq(pool.legalEntityId, scope.legalEntityId),
    scope.instance ? eq(pool.id, scope.instance.id) : undefined,
  )).returning({ id: pool.id });
  if (scope.instance && removed.length === 0) return;
  const [membership] = await ctx.tx.select({ id: pool.id }).from(pool).where(and(eq(pool.organizationId, ctx.organization.id),
    eq(pool.personId, personId), inArray(pool.state, ['invited', 'active']))).limit(1);
  if (membership) return;
  const [elsewhere] = await ctx.tx.select({ id: recruitingCandidacy.id }).from(recruitingCandidacy).where(and(
    eq(recruitingCandidacy.organizationId, ctx.organization.id),
    eq(recruitingCandidacy.personId, personId),
    isNull(recruitingCandidacy.foldedIntoId),
  )).limit(1);
  if (elsewhere) return;
  const profiles = await ctx.tx.delete(recruitingTalentProfile).where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), eq(recruitingTalentProfile.personId, personId))).returning({ id: recruitingTalentProfile.id });
  await eraseAttachedDocuments(ctx, { subjectKind: talentProfileKind, subjectIds: profiles.map(profile => profile.id) });
}

export const privacy = [
  {
    activity: POOL_ACTIVITY,
    purposeKey: 'huvela.recruiting.talent.privacy.pool',
    dataClasses: ['recruitment', 'personal_identity'],
    tables: [recruitingTalentProfile, recruitingPoolMembership],
    legalBasis: 'consent',
    retention: POOL_ACTIVITY,
    async export(ctx: OperationContext, personId: Id) {
      const pool = recruitingPoolMembership;
      const memberships = await ctx.tx.select({ id: pool.id, legalEntityId: pool.legalEntityId, state: pool.state, expiresOn: pool.expiresOn, consentId: pool.consentId, textVersionId: pool.textVersionId })
        .from(pool).where(and(eq(pool.organizationId, ctx.organization.id), eq(pool.personId, personId)));
      return { profiles: await exportProfile(ctx, personId), memberships };
    },
    async erase(ctx: OperationContext, personId: Id, scope: ErasureScope) {
      await eraseProfile(ctx, personId, scope);
    },
  },
  {
    activity: PROSPECT_ACTIVITY,
    purposeKey: 'huvela.recruiting.talent.privacy.prospecting',
    dataClasses: ['recruitment', 'personal_identity'],
    tables: [recruitingProspect],
    legalBasis: 'legitimate_interest',
    retention: PROSPECT_ACTIVITY,
    // No Person until the prospect answers. The contact locator and its due work own this record.
  },
  {
    activity: SUPPRESSION_ACTIVITY,
    purposeKey: 'huvela.recruiting.talent.privacy.suppression',
    dataClasses: ['recruitment', 'personal_identity'],
    tables: [recruitingContactSuppression],
    legalBasis: 'exercise_of_rights',
    retention: SUPPRESSION_ACTIVITY,
    // Restrict use to matching contact, and do not erase the digest just because the person asks.
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
