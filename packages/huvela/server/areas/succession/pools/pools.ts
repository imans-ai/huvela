import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type Lens, activeSubject, covering, denied, lens, log, mayPropose, missing, refused, scope, unitPlace } from '../access';
import { id, membershipInput, note, poolInput } from '../model';
import { acceptProposal, submit } from '../plans/proposals';
import { beforeDisposal, membershipClock, membershipKind, retain } from '../retention';
import { attachOutcome } from '../reviews/reviews';
import { successionPool as p, successionPoolMembership as m } from './schema';

export const poolKind = defineSubjectKind('succession_pool');
export { membershipKind } from '../retention';
export const membershipScreenInput = z.object({ poolId: id.optional(), unitId: id.optional(), poolName: note.optional(), relationshipId: id, justification: note, reviewId: id.optional() });

async function poolCover(ctx: OperationContext, access: Lens, row: Pick<typeof p.$inferSelect, 'unitId' | 'ownerRelationshipId'>) {
  const place = await unitPlace(ctx, row.unitId, access.today);
  const owner = await people(ctx).employment(ctx, { relationshipId: row.ownerRelationshipId });
  return owner ? covering(ctx, access, [place], [owner]) : [];
}

export const savePool = defineCommand('succession.savePool', async (ctx, raw: z.input<typeof poolInput>) => {
  const { id: poolId, ...input } = poolInput.parse(raw);
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length || !(await poolCover(ctx, access, input)).length) throw denied();
  if (input.reviewBy < access.today) throw refused('review_in_past');
  await activeSubject(ctx, input.ownerRelationshipId, access.today);
  const where = and(scope(ctx, p), poolId ? eq(p.id, poolId) : undefined);
  const previous = poolId ? (await ctx.tx.select().from(p).where(where).for('update'))[0] : undefined;
  if (poolId && (!previous || !(await poolCover(ctx, access, previous)).length)) throw missing();
  if (previous && previous.unitId !== input.unitId) throw refused('pool_unit_is_fixed');
  ctx.expectVersion(previous?.version ?? 0);
  const version = (previous?.version ?? 0) + 1;
  const [row] = previous
    ? await ctx.tx.update(p).set({ ...input, version }).where(where).returning()
    : await ctx.tx.insert(p).values({ ...input, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
  if (!row) throw refused('pool_already_exists');
  await recordAuditEvent(ctx, { action: 'succession.pool.saved', subject: { kind: poolKind, id: row.id }, changes: [{ table: p, id: row.id, fields: [p.name, p.purpose, p.ownerRelationshipId] }] });
  return { id: row.id, version };
});

export const proposeMembership = defineCommand('succession.proposeMembership', async (ctx, raw: {
  relationshipId: Id; justification: string; poolId?: Id; unitId?: Id; poolName?: string; reviewId?: Id;
}) => {
  if (!raw.poolId) {
    const relationshipId = id.parse(raw.relationshipId);
    const proposer = await mayPropose(ctx, { relationshipId });
    const access = await lens(ctx, 'read');
    const unitId = id.parse(raw.unitId);
    await unitPlace(ctx, unitId, access.today);
    return submit(ctx, proposer, { kind: 'membership', input: { unitId, poolName: note.parse(raw.poolName), relationshipId, justification: note.parse(raw.justification) } });
  }
  const { poolId, reviewId, ...input } = membershipInput.parse(raw);
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const [pool] = await ctx.tx.select().from(p).where(and(scope(ctx, p), eq(p.id, poolId))).for('update');
  if (!pool) throw missing();
  const subject = await activeSubject(ctx, input.relationshipId, access.today);
  const grants = await covering(ctx, access, [], [subject], await poolCover(ctx, access, pool));
  if (!grants.length) throw missing();
  ctx.expectVersion(0);
  if (reviewId) await attachOutcome(ctx, access, reviewId, subject, grants);
  const [row] = await ctx.tx.insert(m).values({ ...input, poolId, reviewId, personId: subject.personId, organizationId: ctx.organization.id, state: 'proposed' }).onConflictDoNothing().returning();
  if (!row) throw refused('member_already_proposed');
  await recordAuditEvent(ctx, { action: 'succession.membership.proposed', subject: { kind: membershipKind, id: row.id, personId: row.personId }, changes: [{ table: m, id: row.id, fields: [m.state, m.justification] }] });
  return { id: row.id, version: row.version, state: row.state };
});

export const decideMembership = defineCommand('succession.decideMembership', async (ctx, input: { membershipId: Id; accept: boolean; proposalId?: Id }) => {
  const access = await lens(ctx, 'manage');
  if (!access.eligible.length) throw denied();
  const where = and(scope(ctx, m), eq(m.id, id.parse(input.membershipId)));
  const [ref] = await ctx.tx.select({ poolId: m.poolId }).from(m).where(where);
  if (!ref) throw missing();
  const [pool] = await ctx.tx.select().from(p).where(and(scope(ctx, p), eq(p.id, ref.poolId))).for('update');
  const [row] = await ctx.tx.select().from(m).where(where).for('update');
  if (!row || !pool) throw missing();
  const subject = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
  if (!subject || !(await covering(ctx, access, [], [subject], await poolCover(ctx, access, pool))).length) throw missing();
  ctx.expectVersion(row.version);
  if (input.accept ? row.state !== 'proposed' : row.state === 'ended') throw refused('invalid_membership_transition');
  if (input.accept) await activeSubject(ctx, row.relationshipId, access.today);
  if (input.accept && input.proposalId) await acceptProposal(ctx, id.parse(input.proposalId), proposal => proposal.kind === 'membership'
    && proposal.input.relationshipId === row.relationshipId && proposal.input.unitId === pool.unitId && proposal.input.poolName === pool.name);
  const state = input.accept ? 'active' : 'ended';
  const version = row.version + 1;
  await ctx.tx.update(m).set({ state, version, ...(input.accept ? { startedOn: access.today } : { endedOn: access.today }) }).where(where);
  if (!input.accept) await retain(ctx, membershipClock, row.id, [row.personId], { closedOn: access.today, legalEntityId: subject.legalEntityId });
  await recordAuditEvent(ctx, { action: `succession.membership.${state}`, subject: { kind: membershipKind, id: row.id, personId: row.personId }, changes: [{ table: m, id: row.id, fields: [m.state] }] });
  return { id: row.id, version, state };
});

export const pools = defineQuery('succession.pools', async (ctx, _input: Record<string, never>) => {
  const access = await lens(ctx, 'read');
  if (!access.eligible.length) return [];
  const rows = await ctx.tx.select().from(p).where(scope(ctx, p)).orderBy(p.name, p.id);
  const views = [];
  for (const pool of rows) {
    const [grant] = await poolCover(ctx, access, pool);
    if (!grant) continue;
    const members = [];
    for (const row of await ctx.tx.select().from(m).where(and(scope(ctx, m), eq(m.poolId, pool.id)))) {
      if (!await beforeDisposal(ctx, membershipClock, row.id, access.today)) continue;
      const subject = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
      if (!subject || !(await covering(ctx, access, [], [subject], [grant])).length) continue;
      const name = (await people(ctx).displayNames(ctx, { personIds: [subject.personId], purpose: 'everyday' })).get(subject.personId);
      await log(ctx, membershipKind, row.id, grant, [subject.personId]);
      members.push({ id: row.id, version: row.version, name: name ?? null, state: row.state, justification: row.justification, startedOn: row.startedOn, endedOn: row.endedOn });
    }
    await log(ctx, poolKind, pool.id, grant);
    views.push({ id: pool.id, version: pool.version, unitId: pool.unitId, name: pool.name, purpose: pool.purpose, reviewBy: pool.reviewBy, members });
  }
  return views;
});
