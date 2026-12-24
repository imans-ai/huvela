import { and, eq, inArray, notExists, or } from 'drizzle-orm';
import { CLIMATE_RESULTS_TEAM, teamResults } from '../../areas/climate';
import type { TeamAdditional } from '../../areas/insights/boards/ports';
import { PARTICIPATE, REQUISITIONS_REQUEST } from '../../areas/recruiting';
import { recruitingOpening } from '../../areas/recruiting/openings/schema';
import { recruitingRequisition, recruitingRequisitionSlot, recruitingSlotEvent } from '../../areas/recruiting/requisitions/schema';
import { vacationRisks } from '../../areas/time-off';
import { hourBankOf } from '../../areas/worktime';
import { accessContext } from '../../kernel/access';
import type { Period } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import { Instant, LocalDate, TimeZone } from '../../kernel/time';
import { currentTeam } from './team-workforce';

async function recruit(ctx: OperationContext, period: Period): Promise<Pick<TeamAdditional, 'open_slots' | 'time_to_fill'>> {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(PARTICIPATE)) return {};
  const { userId, personId } = await accessContext(ctx);
  if (!userId || !personId) return {};
  const req = recruitingRequisition;
  const slot = recruitingRequisitionSlot;
  const event = recruitingSlotEvent;
  // Slots are shared between a requisition's Openings. When even one is confidential there is no
  // safe way to attribute its remaining capacity to the public Openings, so omit the requisition.
  const confidential = ctx.tx.select({ id: recruitingOpening.id }).from(recruitingOpening).where(and(
    eq(recruitingOpening.organizationId, req.organizationId), eq(recruitingOpening.requisitionId, req.id), eq(recruitingOpening.confidential, true),
  ));
  const slots = await ctx.tx.select({ id: slot.id, state: slot.state, requisitionState: req.state }).from(slot).innerJoin(req, and(
    eq(req.organizationId, slot.organizationId), eq(req.id, slot.requisitionId),
  )).where(and(
    eq(req.organizationId, ctx.organization.id),
    or(eq(req.requestedBy, userId), eq(req.requesterPersonId, personId), eq(req.hiringManagerPersonId, personId)),
    notExists(confidential),
  ));
  const open = slots.filter(({ state, requisitionState }) => requisitionState === 'authorised' && (state === 'authorised' || state === 'reserved')).length;
  const consumed = slots.filter(({ state }) => state === 'consumed').map(({ id }) => id);
  if (consumed.length === 0) return { open_slots: open, time_to_fill: null };
  const events = await ctx.tx.select({ id: event.slotId, kind: event.kind, at: event.at }).from(event).where(and(
    eq(event.organizationId, ctx.organization.id), inArray(event.slotId, consumed), inArray(event.kind, ['authorised', 'consumed']),
  )).orderBy(event.at);
  const opened = new Map<string, Instant>();
  const filled = new Map<string, number>();
  for (const entry of events) {
    if (entry.kind === 'authorised') {
      if (!opened.has(entry.id)) opened.set(entry.id, entry.at);
      continue;
    }
    const start = opened.get(entry.id);
    const on = Instant.inZone(entry.at, TimeZone.utc).date;
    if (start && entry.at >= start && on >= period.from && on <= period.to) {
      filled.set(entry.id, LocalDate.daysBetween(Instant.inZone(start, TimeZone.utc).date, on));
    }
  }
  const days = [...filled.values()].sort((a, b) => a - b);
  const middle = Math.floor(days.length / 2);
  const median = days.length === 0 ? null : ((days[middle]! + days[Math.floor((days.length - 1) / 2)]!) / 2);
  return { open_slots: open, time_to_fill: median };
}

async function releasedEngagement(ctx: OperationContext): Promise<number | null | undefined> {
  if (!ctx.can(CLIMATE_RESULTS_TEAM)) return undefined;
  const rounds = await teamResults(ctx, {});
  const latest = rounds.find(round => round.enpsAsked);
  // No recombination, estimates or fallback to the organization total. Keep the latest eligible
  // release's suppression even if an earlier round had a value.
  const groups = latest?.rows.filter(row => row.depth > 0);
  const enps = groups?.length === 1 ? groups[0]?.enps : null;
  return enps?.state === 'value' ? enps.value : null;
}

async function permitted<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  }
  catch (error) {
    if (HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'unsupported')) return undefined;
    throw error;
  }
}

export async function teamAdditional(ctx: OperationContext, period: Period): Promise<TeamAdditional> {
  const team = new Set((await currentTeam(ctx)).map(row => row.relationshipId));
  const risks = await permitted(() => vacationRisks(ctx, { lens: 'team' }));
  const vacation = risks?.items.filter(item => team.has(item.relationshipId) && item.bucket !== 'cash_out_window_open').length;
  let balance: number | undefined;
  for (const relationshipId of team) {
    const bank = await permitted(() => hourBankOf(ctx, { lens: 'team', relationshipId }));
    if (bank) balance = (balance ?? 0) + bank.posted.balanceSeconds;
  }
  return {
    ...(await recruit(ctx, period)),
    hour_bank: balance,
    vacation_risk: vacation,
    engagement: await permitted(() => releasedEngagement(ctx)),
  };
}
