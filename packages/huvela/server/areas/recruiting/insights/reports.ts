import { and, desc, eq, exists, gt, gte, inArray, isNull, lt, lte, notExists, or, sql } from 'drizzle-orm';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { protectedAggregate } from '../../people';
import { inOrdinaryUse } from '../candidacies/access';
import { recruitingCandidacy as candidacies, recruitingCandidacyTransition as transitions } from '../candidacies/schema';
import { STAGE_KINDS } from '../configuration/domain/model';
import { groupErrors } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import { recruitingCloseReason } from '../configuration/schema';
import { recruitingInterview as interviews } from '../evaluation/schema';
import { recruitingOffer as offers, recruitingOfferRevision } from '../offers/schema';
import { recruitingOpening as openings, recruitingOpeningMember as members } from '../openings/schema';
import { recruitingRequisition as requisitions, recruitingRequisitionSlot as slots, recruitingSlotEvent as slotEvents } from '../requisitions/schema';
import { grantScopes } from '../requisitions/scope';

export const RECRUITING_INSIGHTS = 'huvela.recruiting.insights_view';
const CAPABILITY = RECRUITING_INSIGHTS;
const { noPermission, refuse, notFound } = groupErrors('insights');
type Filter = { readonly openingId?: Id; readonly from?: Instant; readonly until?: Instant };
type Scope = Awaited<ReturnType<typeof scopeOf>>;

async function scopeOf(ctx: OperationContext) {
  if (!ctx.can(CAPABILITY)) throw noPermission(CAPABILITY);
  const scope = await grantScopes(ctx, CAPABILITY);
  if (!scope?.scopes.length) throw refuse('no_access', 'insights_scope_required');
  return scope;
}

async function openingsOf(ctx: OperationContext, scope: Scope, filter: Filter) {
  const rows = await ctx.tx.select({ id: openings.id, requisitionId: openings.requisitionId, state: openings.state, title: openings.title }).from(openings)
    .where(and(eq(openings.organizationId, ctx.organization.id), eq(openings.confidential, false), scope.where({ legalEntity: openings.legalEntityId, unit: openings.unitId }), filter.openingId ? eq(openings.id, filter.openingId) : undefined));
  if (filter.openingId && rows.length === 0) throw notFound('opening');
  return rows;
}

const candidateColumns = { id: candidacies.id, openingId: candidacies.openingId, createdAt: transitions.at, source: candidacies.source, origin: candidacies.origin, state: candidacies.state, outcome: candidacies.outcome, cannotInformAt: candidacies.cannotInformAt };

const candidatesOf = (ctx: OperationContext, openingIds: Id[]) => openingIds.length === 0
  ? []
  : ctx.tx.select(candidateColumns).from(candidacies)
      .innerJoin(transitions, and(eq(transitions.organizationId, candidacies.organizationId), eq(transitions.candidacyId, candidacies.id), eq(transitions.event, 'created')))
      .where(and(eq(candidacies.organizationId, ctx.organization.id), inArray(candidacies.openingId, openingIds), inOrdinaryUse(ctx)));

const visitsOf = (ctx: OperationContext, ids: Id[]) => ids.length === 0
  ? []
  : ctx.tx.select({ id: transitions.candidacyId, at: transitions.at, kind: transitions.toKind, outcome: transitions.outcome }).from(transitions)
      .where(and(eq(transitions.organizationId, ctx.organization.id), inArray(transitions.candidacyId, ids)));

async function candidatesFor(ctx: OperationContext, filter: Filter) {
  return candidatesOf(ctx, (await openingsOf(ctx, await scopeOf(ctx), filter)).map(row => row.id));
}

export const openingFunnel = defineQuery('recruiting.openingFunnel', async (ctx, filter: Filter) => {
  const candidates = (await candidatesFor(ctx, filter)).filter(row => inWindow(row.createdAt, filter));
  const visits = await visitsOf(ctx, candidates.map(row => row.id));
  const entered = new Map<Id, Set<string>>();
  const hired = new Set<Id>();
  for (const visit of visits) {
    if (filter.until && visit.at >= filter.until) continue;
    if (visit.outcome === 'hired') hired.add(visit.id);
    if (!visit.kind) continue;
    const kinds = entered.get(visit.id) ?? new Set<string>();
    kinds.add(visit.kind);
    entered.set(visit.id, kinds);
  }
  return STAGE_KINDS.map((kind, index) => ({ kind,
    entered: candidates.filter(row => entered.get(row.id)?.has(kind)).length,
    reached: candidates.filter(row => (filter.until ? hired.has(row.id) : row.outcome === 'hired') || STAGE_KINDS.slice(index).some(later => entered.get(row.id)?.has(later))).length,
  }));
});

const elapsedDays = (from: Instant, to: Instant) => Math.max(0, Instant.durationBetween(from, to).toSeconds() / 86400);
const inWindow = (at: Instant | null, { from, until }: Filter) => at !== null && (!from || at >= from) && (!until || at < until);

export const timeToFill = defineQuery('recruiting.timeToFill', async (ctx, filter: Filter) => {
  const reached = await openingsOf(ctx, await scopeOf(ctx), filter);
  const candidates = await candidatesOf(ctx, reached.map(row => row.id));
  const byId = new Map(candidates.map(row => [row.id, row]));
  if (!candidates.length) return [];
  const rows = await ctx.tx.select({ candidate: offers.candidacyId, slot: offers.slotId, acceptedAt: offers.responseAt, terms: recruitingOfferRevision.terms,
    authorisedAt: sql<Instant | null>`(${ctx.tx.select({ at: slotEvents.at }).from(slotEvents).where(and(eq(slotEvents.organizationId, offers.organizationId), eq(slotEvents.slotId, offers.slotId), eq(slotEvents.kind, 'authorised'), lte(slotEvents.at, offers.responseAt))).orderBy(desc(slotEvents.at)).limit(1)})`.mapWith((value: string | null) => value === null ? null : Instant.parse(value)),
  }).from(offers)
    .innerJoin(slots, and(eq(slots.organizationId, offers.organizationId), eq(slots.id, offers.slotId), eq(slots.offerId, offers.id), eq(slots.state, 'consumed')))
    .innerJoin(recruitingOfferRevision, and(eq(recruitingOfferRevision.organizationId, offers.organizationId), eq(recruitingOfferRevision.offerId, offers.id), eq(recruitingOfferRevision.revision, offers.revision)))
    .where(and(eq(offers.organizationId, ctx.organization.id), eq(offers.state, 'accepted'), inArray(offers.candidacyId, candidates.map(row => row.id))));
  return reached.map((opening) => {
    const distribution = rows.flatMap((row) => {
      const candidate = byId.get(row.candidate);
      if (candidate?.openingId !== opening.id || !row.authorisedAt || !row.acceptedAt || !inWindow(row.acceptedAt, filter)) return [];
      return [{ fillDays: elapsedDays(row.authorisedAt, row.acceptedAt), hireDays: elapsedDays(candidate.createdAt, row.acceptedAt), toStartDays: LocalDate.daysBetween(LocalDate.parse(row.authorisedAt.slice(0, 10)), row.terms.start) }];
    }).sort((a, b) => a.fillDays - b.fillDays);
    const middle = Math.floor(distribution.length / 2);
    const medianDays = distribution.length === 0 ? null : (distribution[middle]!.fillDays + distribution[Math.floor((distribution.length - 1) / 2)]!.fillDays) / 2;
    return { openingId: opening.id, title: opening.title, medianDays, distribution };
  });
});

export const sourceReport = defineQuery('recruiting.sourceReport', async (ctx, filter: Filter) => {
  const candidates = await candidatesFor(ctx, filter);
  const ids = candidates.map(row => row.id);
  if (!ids.length) return [];
  const held = await ctx.tx.select({ id: interviews.candidacyId, at: interviews.startsAt }).from(interviews).where(and(eq(interviews.organizationId, ctx.organization.id), inArray(interviews.candidacyId, ids), eq(interviews.state, 'held')));
  const sent = await ctx.tx.select({ id: offers.candidacyId, offer: offers.id, state: offers.state, at: offers.sentAt, response: offers.responseAt }).from(offers).where(and(eq(offers.organizationId, ctx.organization.id), inArray(offers.candidacyId, ids)));
  const expiredIds = sent.filter(row => row.state === 'expired').map(row => row.offer);
  const expirations = filter.until && expiredIds.length
    ? await ctx.tx.select({ offer: slotEvents.offerId, at: slotEvents.at }).from(slotEvents).where(and(
        eq(slotEvents.organizationId, ctx.organization.id), inArray(slotEvents.offerId, expiredIds), eq(slotEvents.kind, 'released'), eq(slotEvents.reason, 'expired'),
      ))
    : [];
  const expiredAt = new Map(expirations.map(row => [row.offer, row.at]));
  const hires = filter.until ? await visitsOf(ctx, ids) : [];
  // Operational source labels are free text; the analytics release groups by coded origin.
  const source = new Map(candidates.map(row => [row.id, filter.until ? row.origin : row.source ?? row.origin]));
  return [...new Set(source.values())].sort().map(code => ({ source: code,
    candidacies: candidates.filter(row => source.get(row.id) === code && inWindow(row.createdAt, filter)).length,
    interviews: held.filter(row => source.get(row.id) === code && inWindow(row.at, filter)).length,
    offers: sent.filter(row => source.get(row.id) === code && inWindow(row.at, filter)).length,
    hires: filter.until
      ? new Set(hires.filter(row => row.outcome === 'hired' && inWindow(row.at, filter) && source.get(row.id) === code).map(row => row.id)).size
      : candidates.filter(row => source.get(row.id) === code && row.outcome === 'hired').length,
    accepted: sent.filter(row => row.state === 'accepted' && source.get(row.id) === code && (!filter.until || inWindow(row.response, filter))).length,
    decidedOffers: sent.filter(row => ['accepted', 'declined', 'expired'].includes(row.state) && source.get(row.id) === code
      && (!filter.until || inWindow(row.state === 'expired' ? expiredAt.get(row.offer) ?? null : row.response, filter))).length,
  }));
});

export const reasonsReport = defineQuery('recruiting.reasonsReport', async (ctx, filter: Filter) => {
  const candidates = await candidatesFor(ctx, filter);
  if (!candidates.length) return { reasons: [], notInformed: 0 };
  const rows = await ctx.tx.select({ outcome: transitions.outcome, code: recruitingCloseReason.code, name: recruitingCloseReason.name, reasonClass: recruitingCloseReason.reasonClass }).from(transitions)
    .innerJoin(recruitingCloseReason, and(eq(recruitingCloseReason.organizationId, transitions.organizationId), eq(recruitingCloseReason.id, transitions.closeReasonId)))
    .where(and(eq(transitions.organizationId, ctx.organization.id), inArray(transitions.candidacyId, candidates.map(row => row.id)), inArray(transitions.outcome, ['rejected', 'withdrawn'])));
  const counts = new Map<string, (typeof rows)[number] & { count: number }>();
  for (const row of rows) {
    const key = JSON.stringify(row);
    counts.set(key, { ...row, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  return { reasons: [...counts.values()], notInformed: candidates.filter(row => row.cannotInformAt !== null).length };
});

export const requisitionAgeing = defineQuery('recruiting.requisitionAgeing', async (ctx, input: { readonly until?: Instant }) => {
  const scope = await scopeOf(ctx);
  const hidden = ctx.tx.select({ id: openings.id }).from(openings).where(and(eq(openings.organizationId, requisitions.organizationId), eq(openings.requisitionId, requisitions.id), eq(openings.confidential, true)));
  const rows = await ctx.tx.select({ id: requisitions.id, title: requisitions.title, slot: slots.id, authorisedAt: slotEvents.at }).from(slots)
    .innerJoin(requisitions, and(eq(requisitions.organizationId, slots.organizationId), eq(requisitions.id, slots.requisitionId)))
    .innerJoin(slotEvents, and(eq(slotEvents.organizationId, slots.organizationId), eq(slotEvents.slotId, slots.id), eq(slotEvents.kind, 'authorised')))
    .where(and(eq(slots.organizationId, ctx.organization.id), scope.where({ legalEntity: requisitions.legalEntityId, unit: requisitions.unitId }), notExists(hidden),
      input.until
        ? and(lt(slotEvents.at, input.until), sql`(
        select e.kind from huvela.recruiting_slot_event e
        where e.organization_id = ${slots.organizationId} and e.slot_id = ${slots.id} and e.at < ${input.until}
        order by e.at desc, e.id desc limit 1
      ) in ('authorised', 'released')`)
        : eq(slots.state, 'authorised'),
    ))
    .orderBy(desc(slotEvents.at));
  const seen = new Set<Id>();
  return rows.flatMap((row) => {
    if (seen.has(row.slot)) return [];
    seen.add(row.slot);
    return [{ requisitionId: row.id, title: row.title, slotId: row.slot, days: elapsedDays(row.authorisedAt, input.until ?? ctx.clock.now()) }];
  });
});

export const workload = defineQuery('recruiting.workload', async (ctx, filter: Filter) => {
  const reached = await openingsOf(ctx, await scopeOf(ctx), filter);
  const ids = reached.filter(row => ['open', 'paused'].includes(row.state)).map(row => row.id);
  if (!ids.length) return [];
  const today = recruitingToday(ctx);
  const team = await ctx.tx.select({ openingId: members.openingId }).from(members).where(and(eq(members.organizationId, ctx.organization.id), inArray(members.openingId, ids), eq(members.role, 'recruiter'), lte(members.validFrom, today), or(isNull(members.validTo), gt(members.validTo, today))));
  const candidates = await candidatesOf(ctx, ids);
  return reached.filter(row => ids.includes(row.id)).map(row => ({ openingId: row.id, title: row.title, recruiters: team.filter(member => member.openingId === row.id).length, active: candidates.filter(candidate => candidate.openingId === row.id && candidate.state === 'active').length }));
});

export const diversityFunnel = defineCommand('recruiting.diversityFunnel', async (ctx, input: { readonly period: string; readonly dimension: string }) => {
  if (!ctx.can(CAPABILITY)) throw noPermission(CAPABILITY);
  const quarter = /^(\d{4})-Q([1-4])$/.exec(input.period);
  if (!quarter) throw refuse('invalid_input', 'insights_period_invalid', ['period']);
  const from = LocalDate.of(Number(quarter[1]), 1 + (Number(quarter[2]) - 1) * 3, 1);
  const fromAt = Instant.parse(`${from}T00:00:00Z`);
  const untilAt = Instant.parse(`${LocalDate.addMonths(from, 3)}T00:00:00Z`);
  const open = ctx.tx.select({ id: openings.id }).from(openings).where(and(eq(openings.id, candidacies.openingId), eq(openings.organizationId, candidacies.organizationId), eq(openings.confidential, false)));
  const candidates = await ctx.tx.select({ id: candidacies.id, personId: candidacies.personId }).from(candidacies)
    .where(and(eq(candidacies.organizationId, ctx.organization.id), inOrdinaryUse(ctx), exists(open), gte(candidacies.createdAt, fromAt), lt(candidacies.createdAt, untilAt)));
  const visits = await visitsOf(ctx, candidates.map(row => row.id));
  const stages = [...STAGE_KINDS, 'hired'];
  const rankByCandidacy = new Map<Id, number>();
  for (const visit of visits) {
    if (visit.at >= untilAt) continue;
    const rank = stages.indexOf(visit.outcome === 'hired' ? 'hired' : visit.kind ?? '');
    rankByCandidacy.set(visit.id, Math.max(rankByCandidacy.get(visit.id) ?? -1, rank));
  }
  const rankByPerson = new Map<Id, number>();
  for (const candidate of candidates) rankByPerson.set(candidate.personId, Math.max(rankByPerson.get(candidate.personId) ?? -1, rankByCandidacy.get(candidate.id) ?? -1));
  return protectedAggregate(ctx, { purpose: 'recruiting_funnel', ...input, cohort: [...rankByPerson].map(([personId, rank]) => ({ personId, stage: stages[rank] ?? 'not_entered' })) });
});

export const recruitingInsights = defineQuery('recruiting.insights', async (ctx, input: Filter) => {
  if (!ctx.can(CAPABILITY)) throw noPermission(CAPABILITY);
  // The Host Permission opens the page. Only an in-force Grant makes its reports visible.
  if (!(await grantScopes(ctx, CAPABILITY))?.scopes.length) return { kind: 'no_scope' } as const;
  const funnel = await openingFunnel(ctx, input);
  const fill = await timeToFill(ctx, input);
  const sources = await sourceReport(ctx, input);
  const reasons = await reasonsReport(ctx, input);
  const ageing = await requisitionAgeing(ctx, {});
  const load = await workload(ctx, input);
  return { kind: 'report', funnel, fill, sources, reasons, ageing, load } as const;
});
