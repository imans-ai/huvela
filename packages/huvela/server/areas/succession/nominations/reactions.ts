import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type movementApplied, personKind } from '../../people';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { MergeRepoint } from '../../../kernel/people-port';
import { people } from '../../../kernel/people-port';
import { clockedItemOf, recordItemEvent } from '../../../kernel/privacy';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone, today } from '../../../kernel/time';
import { postAt, refused, scope } from '../access';
import { riskClock, riskKind } from '../judgements/risks';
import { successionExitRisk as risk } from '../judgements/schema';
import { day, id } from '../model';
import { successionPlan as plan, successionProposal as proposal } from '../plans/schema';
import { successionPoolMembership as member } from '../pools/schema';
import { membershipClock, nominationClock, retain } from '../retention';
import { nominationKind } from './bench';
import { successionNomination as n } from './schema';

const change = z.object({ movementId: id, personId: id, effectiveDate: day, type: z.string() });
export const movementWork = defineWorkKind('succession.reconcileMovement', change);

export async function reactToMovement(ctx: CommandContext, data: z.output<typeof movementApplied.data>) {
  if (!['termination', 'job_change', 'transfer', 'reinstatement'].includes(data.type)) return;
  const on = LocalDate.addDays(data.effectiveDate, data.type === 'termination' ? 1 : 0);
  if (on > today(ctx.clock, TimeZone.utc)) {
    await schedule(ctx, movementWork, { subject: { kind: personKind, id: data.personId }, key: `succession:${data.movementId}`,
      due: Instant.startOfDay(on, TimeZone.utc), payload: change.parse(data) });
    return;
  }
  await reconcileMovement(ctx, data);
}

export async function reconcileMovement(ctx: CommandContext, data: z.output<typeof change>) {
  const on = LocalDate.addDays(data.effectiveDate, data.type === 'termination' ? 1 : 0);
  const employed = (await people(ctx).relationshipsOf(ctx, { personId: data.personId, on })).length > 0;
  const rows = await ctx.tx.select().from(n).where(and(scope(ctx, n), eq(n.personId, data.personId), inArray(n.state, ['proposed', 'confirmed']))).for('update');
  for (const row of rows) {
    let state: typeof n.$inferSelect.state = row.state;
    if (data.type === 'termination' && !employed) state = 'lapsed';
    else {
      const [parent] = await ctx.tx.select().from(plan).where(and(scope(ctx, plan), eq(plan.id, row.planId), eq(plan.state, 'active')));
      if (parent && (await postAt(ctx, parent.post, on)).incumbents.some(person => person.personId === row.personId)) state = 'realised';
    }
    if (row.contextChanged && state === row.state) continue;
    await ctx.tx.update(n).set({ state, contextChanged: true, version: row.version + 1 }).where(and(scope(ctx, n), eq(n.id, row.id)));
    if (state === 'lapsed' || state === 'realised') {
      const subject = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
      await retain(ctx, nominationClock, row.id, [row.personId], { closedOn: on, legalEntityId: subject?.legalEntityId });
    }
    await recordAuditEvent(ctx, { action: 'succession.nomination.reconciled', subject: { kind: nominationKind, id: row.id, personId: row.personId },
      changes: [{ table: n, id: row.id, fields: [n.state, n.contextChanged] }] });
  }
  if ((data.type === 'termination' && !employed) || (data.type === 'reinstatement' && employed)) {
    const employmentEndedOn = employed ? null : data.effectiveDate;
    const nominations = await ctx.tx.select().from(n).where(and(scope(ctx, n), eq(n.personId, data.personId)));
    const memberships = await ctx.tx.select().from(member).where(and(scope(ctx, member), eq(member.personId, data.personId)));
    for (const [clock, records] of [[nominationClock, nominations], [membershipClock, memberships]] as const) {
      for (const row of records) {
        const subject = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
        await retain(ctx, clock, row.id, [row.personId], { employmentEndedOn, legalEntityId: subject?.legalEntityId });
      }
    }
    const risks = await ctx.tx.select({ id: risk.id }).from(risk).where(and(scope(ctx, risk), eq(risk.personId, data.personId)));
    for (const row of risks) {
      const item = { kind: riskKind, id: row.id };
      const tracked = await clockedItemOf(ctx, { clock: riskClock, item });
      if (tracked?.state === 'counting') await recordItemEvent(ctx, { clock: riskClock, item, event: 'employmentEnded', on: employed ? null : data.effectiveDate });
    }
  }
}

/** Runs inside the merge, so an overlap aborts the identity change itself. */
export const successionMerge: MergeRepoint = {
  module: 'succession', moves: [n.personId, member.personId, risk.personId, proposal.proposerPersonId],
  async repoint(ctx, { from, to }) {
    const nominees = await ctx.tx.select({ planId: n.planId, personId: n.personId }).from(n).where(and(scope(ctx, n), inArray(n.personId, [from, to])));
    const survivor = new Set(nominees.filter(row => row.personId === to).map(row => row.planId));
    if (nominees.some(row => row.personId === from && survivor.has(row.planId))) throw refused('merge_overlapping_nominations');
    const duplicates = await ctx.tx.select({ id: member.id }).from(member).where(and(scope(ctx, member), eq(member.personId, from),
      sql`${member.poolId} in (select "pool_id" from ${member} where ${scope(ctx, member)} and ${member.personId} = ${to})`));
    if (duplicates.length) throw refused('merge_overlapping_memberships');
    const ns = await ctx.tx.update(n).set({ personId: to, version: sql`${n.version} + 1` }).where(and(scope(ctx, n), eq(n.personId, from))).returning({ id: n.id });
    const ms = await ctx.tx.update(member).set({ personId: to, version: sql`${member.version} + 1` }).where(and(scope(ctx, member), eq(member.personId, from))).returning({ id: member.id });
    const rs = await ctx.tx.update(risk).set({ personId: to }).where(and(scope(ctx, risk), eq(risk.personId, from))).returning({ id: risk.id });
    const ps = await ctx.tx.update(proposal).set({ proposerPersonId: to }).where(and(scope(ctx, proposal), eq(proposal.proposerPersonId, from))).returning({ id: proposal.id });
    const changes = [...ns.map(({ id }) => ({ table: n, id, fields: [n.personId] })), ...ms.map(({ id }) => ({ table: member, id, fields: [member.personId] })),
      ...rs.map(({ id }) => ({ table: risk, id, fields: [risk.personId] })), ...ps.map(({ id }) => ({ table: proposal, id, fields: [proposal.proposerPersonId] }))];
    if (changes.length) await recordAuditEvent(ctx, { action: 'succession.person.repointed', subject: { kind: 'person', id: to }, changes });
  },
};
