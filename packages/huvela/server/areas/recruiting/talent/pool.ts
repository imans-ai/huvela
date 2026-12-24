import { and, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { documentFacts } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { activeOnly, declarations, endPurpose } from '../../../kernel/privacy';
import { type DueWork, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { reachedCandidacies } from '../candidacies/access';
import { candidateContacts } from '../candidacies/ports';
import { recruitingCandidacy } from '../candidacies/schema';
import { groupErrors } from '../configuration/errors';
import { RECRUITING_MANAGE, recruitingToday } from '../configuration/kinds';
import { checkSuppression, contactDigests, notSuppressed } from './contacts';
import { POOL_ACTIVITY, POOL_PURPOSE, poolMembershipKind } from './kinds';
import { periodsOf } from './periods';
import { type PoolProof, poolConsents } from './ports';
import { acceptProspect, checkPolicyVersion } from './prospects';
import { recruitingPoolMembership as pool } from './schema';

const { refuse } = groupErrors('talent');
export type Membership = typeof pool.$inferSelect;
const subjectOf = (row: Membership) => ({ kind: poolMembershipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId });
export const poolInTenant = (ctx: OperationContext) => eq(pool.organizationId, ctx.organization.id);
export const poolDeadline = defineWorkKind('recruiting.poolDeadline', z.object({ id: Id.schema }));

/** Ordinary recruitment can never see a restricted, expired or suppressed membership. */
export function visibleMemberships(ctx: OperationContext) {
  return and(poolInTenant(ctx), inArray(pool.state, ['invited', 'active']), or(isNull(pool.expiresOn), gt(pool.expiresOn, recruitingToday(ctx))),
    notSuppressed(ctx, pool.contactDigests),
    declarations().some(({ declaration }) => declaration.activity === POOL_ACTIVITY)
      ? activeOnly(ctx, {
          activity: POOL_ACTIVITY, person: pool.personId, legalEntity: pool.legalEntityId, instance: { kind: poolMembershipKind, id: pool.id },
        })
      : undefined,
  );
}

export const poolReachSource = (ctx: OperationContext) => sql`select ${pool.personId} as person_id, null::uuid as relationship_id, ${pool.legalEntityId} as legal_entity_id, null::uuid as unit_id
  from ${pool} where ${visibleMemberships(ctx)} and ${pool.state} = 'active'`;

export async function poolCandidateHolders(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  if (personIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ id: pool.personId }).from(pool).where(and(visibleMemberships(ctx), eq(pool.state, 'active'), inArray(pool.personId, [...personIds])));
  return new Set(rows.map(row => row.id));
}

export async function personContactDigests(ctx: OperationContext, personId: Id): Promise<string[]> {
  const known = (await candidateContacts(ctx, [personId])).get(personId);
  return [...new Set([
    ...(known?.emails ?? []).flatMap(email => contactDigests(ctx, { email })),
    ...(known?.phones ?? []).flatMap(phone => contactDigests(ctx, { phone })),
  ])];
}

async function authorizeMembership(ctx: OperationContext, subject: { personId: Id; legalEntityId: Id }) {
  await authorize(ctx, { capability: RECRUITING_MANAGE, subject, classes: ['recruitment', 'personal_identity'] });
  if ((await linkedPersonOf(ctx)) === subject.personId) throw refuse('no_access', 'own_pool_membership');
}

async function auditMembership(ctx: CommandContext, row: Membership, action: string) {
  await recordAuditEvent(ctx, { action, subject: subjectOf(row), changes: [{ table: pool, id: row.id, fields: [pool.state, pool.consentId, pool.textVersionId, pool.expiresOn] }] });
}

async function scheduleDeadline(ctx: CommandContext, row: Membership) {
  if (row.expiresOn === null) return;
  await schedule(ctx, poolDeadline, { subject: subjectOf(row), key: `pool:${row.id}:${row.expiresOn}`, due: { date: row.expiresOn, timeZone: TimeZone.utc }, payload: { id: row.id } });
}

async function endMembership(ctx: CommandContext, row: Membership, state: 'expired' | 'withdrawn', anchor: LocalDate) {
  await ctx.tx.update(pool).set({ state, version: row.version + 1 }).where(and(poolInTenant(ctx), eq(pool.id, row.id)));
  await endPurpose(ctx, { activity: POOL_ACTIVITY, legalEntityId: row.legalEntityId, personId: row.personId, instance: { kind: poolMembershipKind, id: row.id }, anchor });
  await auditMembership(ctx, row, `recruiting.pool.${state}`);
}

export async function onPoolDeadline(ctx: CommandContext, work: DueWork<{ id: Id }>) {
  const [row] = await ctx.tx.select().from(pool).where(and(poolInTenant(ctx), eq(pool.id, work.payload.id), eq(pool.state, 'invited'))).for('update');
  if (row?.expiresOn && row.expiresOn <= recruitingToday(ctx)) await endMembership(ctx, row, 'expired', row.expiresOn);
}

export async function onPoolConsentEnded(ctx: CommandContext, event: { consentId: Id; purpose: string; legalEntityId: Id; personId: Id }, state: 'expired' | 'withdrawn', occurredAt: Instant) {
  if (event.purpose !== POOL_PURPOSE) return;
  const [row] = await ctx.tx.select().from(pool).where(and(poolInTenant(ctx), eq(pool.consentId, event.consentId), eq(pool.legalEntityId, event.legalEntityId), eq(pool.personId, event.personId), eq(pool.state, 'active'))).for('update');
  if (row) await endMembership(ctx, row, state, state === 'expired' && row.expiresOn ? row.expiresOn : Instant.inZone(occurredAt, TimeZone.utc).date);
}

export const inviteToPool = defineCommand('recruiting.inviteToPool', async (ctx, input: { personId: Id; legalEntityId: Id; prospectId?: Id; declaredMinor?: boolean }) => {
  await authorizeMembership(ctx, input);
  ctx.expectVersion(0);
  if (input.declaredMinor) throw refuse('domain_rule_violated', 'minor_pool_unavailable');
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const on = recruitingToday(ctx);
  const digests = await personContactDigests(ctx, input.personId);
  await checkSuppression(ctx, digests);
  if (input.prospectId) await acceptProspect(ctx, { id: input.prospectId, legalEntityId: entity.id, digests });
  else {
    const reached = await reachedCandidacies(ctx, and(eq(recruitingCandidacy.personId, input.personId), eq(recruitingCandidacy.legalEntityId, entity.id)));
    if (!reached.some(item => item.granted && item.contacts)) throw new HuvelaError('not_found');
  }
  const [previous] = await ctx.tx.select().from(pool).where(and(poolInTenant(ctx), eq(pool.personId, input.personId), eq(pool.legalEntityId, entity.id), inArray(pool.state, ['invited', 'active']))).for('update');
  if (previous) {
    if (!previous.expiresOn || previous.expiresOn > on) throw refuse('domain_rule_violated', 'already_in_pool');
    await endMembership(ctx, previous, 'expired', previous.expiresOn);
  }
  const [row] = await ctx.tx.insert(pool).values({
    organizationId: ctx.organization.id, personId: input.personId, legalEntityId: entity.id, state: 'invited', contactDigests: digests,
    expiresOn: LocalDate.addDays(on, periodsOf(entity, on).silenceDays),
  }).onConflictDoNothing().returning();
  if (!row) throw refuse('domain_rule_violated', 'already_in_pool');
  await scheduleDeadline(ctx, row);
  await auditMembership(ctx, row, 'recruiting.pool.invited');
  return { id: row.id, state: row.state, version: row.version };
});

async function lockedMembership(ctx: CommandContext, id: Id): Promise<Membership> {
  const [row] = await ctx.tx.select().from(pool).where(and(poolInTenant(ctx), eq(pool.id, id))).for('update');
  if (!row) throw new HuvelaError('not_found');
  await authorizeMembership(ctx, row);
  ctx.expectVersion(row.version);
  return row;
}

export interface PoolConsentInput extends PoolProof {
  readonly id: Id;
  readonly evidenceDocumentId: Id;
  readonly textDocumentId: Id;
  readonly textVersionId: Id;
  readonly expiresOn?: LocalDate;
}

/** Record an opt-in or a new evidenced renewal of the active consent. */
export const recordPoolConsent = defineCommand('recruiting.recordPoolConsent', async (ctx, input: PoolConsentInput) => {
  const row = await lockedMembership(ctx, input.id);
  const today = recruitingToday(ctx);
  if ((row.state !== 'invited' && row.state !== 'active') || (row.expiresOn !== null && row.expiresOn <= today)) throw refuse('domain_rule_violated', 'pool_not_available');
  const digests = [...new Set([...row.contactDigests, ...await personContactDigests(ctx, row.personId)])];
  await checkSuppression(ctx, digests);
  const evidence = (await documentFacts(ctx, { personIds: [row.personId] })).find(document => document.id === input.evidenceDocumentId);
  if (evidence?.legalEntityId !== row.legalEntityId || !evidence.current) throw refuse('invalid_input', 'invalid_pool_evidence', ['evidenceDocumentId']);
  await checkPolicyVersion(ctx, row.legalEntityId, input.textDocumentId, input.textVersionId);
  const periods = periodsOf(await getLegalEntity(ctx, { id: row.legalEntityId }), today);
  const givenOn = input.givenAt ? Instant.inZone(input.givenAt, TimeZone.utc).date : today;
  const maximumExpiry = LocalDate.addMonths(givenOn, periods.consentMonths);
  const expiresOn = input.expiresOn ?? maximumExpiry;
  if (expiresOn <= today || expiresOn > maximumExpiry) throw refuse('invalid_input', 'invalid_pool_expiry', ['expiresOn']);
  if (row.consentId !== null) {
    if (row.reviewOn !== null && row.reviewOn > today) throw refuse('domain_rule_violated', 'renewal_not_due');
    if (row.evidenceDocumentId === evidence.id) throw refuse('invalid_input', 'new_pool_evidence_required', ['evidenceDocumentId']);
    await poolConsents().withdraw(ctx, { id: row.consentId }, row.consentVersion ?? undefined);
  }
  const consent = await poolConsents().record(ctx, { ...input, personId: row.personId, legalEntityId: row.legalEntityId, expiresOn });
  const [updated] = await ctx.tx.update(pool).set({
    state: 'active', consentId: consent.id, consentVersion: consent.version, textVersionId: consent.textVersionId,
    evidenceDocumentId: consent.evidenceDocumentId, expiresOn, reviewOn: LocalDate.addDays(expiresOn, -periods.renewalDays), contactDigests: digests, version: row.version + 1,
  }).where(and(poolInTenant(ctx), eq(pool.id, row.id))).returning();
  await auditMembership(ctx, updated!, 'recruiting.pool.consent_recorded');
  return { id: row.id, consent, version: updated!.version };
});

export const withdrawFromPool = defineCommand('recruiting.withdrawFromPool', async (ctx, input: { id: Id; reason?: string }) => {
  const row = await lockedMembership(ctx, input.id);
  const today = recruitingToday(ctx);
  if ((row.state !== 'invited' && row.state !== 'active') || (row.expiresOn !== null && row.expiresOn <= today)) throw refuse('domain_rule_violated', 'pool_not_available');
  if (row.consentId) await poolConsents().withdraw(ctx, { id: row.consentId, reason: input.reason }, row.consentVersion ?? undefined);
  await endMembership(ctx, row, 'withdrawn', today);
  return { id: row.id, state: 'withdrawn' as const, version: row.version + 1 };
});

export const excludeOwnMemberships = async (ctx: OperationContext) => {
  const me = await linkedPersonOf(ctx);
  return me ? ne(pool.personId, me) : undefined;
};
