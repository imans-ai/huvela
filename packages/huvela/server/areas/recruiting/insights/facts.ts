import { and, eq, gte, lt, notExists } from 'drizzle-orm';
import { covers } from '../../../kernel/access';
import type { FactSourceRegistration } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { recruitingToday } from '../configuration/kinds';
import { recruitingOpening as openings } from '../openings/schema';
import { recruitingRequisition as requisitions, recruitingRequisitionSlot as slots, recruitingSlotEvent as events } from '../requisitions/schema';
import { grantScopes } from '../requisitions/scope';
import { RECRUITING_INSIGHTS } from './reports';

type CandidateFact = 'candidacy_fact' | 'transition_fact' | 'interview_fact' | 'offer_fact';
const key = { role: 'key', type: 'id', dataClass: 'recruitment' } as const;
const date = { role: 'date', type: 'date', dataClass: 'recruitment' } as const;
const code = { role: 'dimension', type: 'code', dataClass: 'recruitment' } as const;
const common = {
  version: 1, grain: 'event', supportsAsKnownAt: false, restricted: 'excluded',
  excludesKey: 'huvela.recruiting.insights.excluded',
  closedThrough: async ctx => LocalDate.addDays(recruitingToday(ctx), -1),
  coverage: async () => ({ completeSince: null }),
} satisfies Omit<FactSourceRegistration, 'code' | 'subject' | 'columns' | 'rows'>;

function bounds(period: Parameters<FactSourceRegistration['rows']>[1]['period']) {
  return { from: Instant.parse(`${period.from}T00:00:00Z`), until: Instant.parse(`${LocalDate.addDays(period.to, 1)}T00:00:00Z`) };
}

function candidateSource(fact: CandidateFact): FactSourceRegistration {
  return {
    ...common, code: `recruiting.${fact}`, subject: 'candidacy', columns: { candidacy: key, opening: key, date, state: code },
    async rows() {
      // Recruiting has its own reach, including candidates who have no relationship on the spine.
      // Register the coded contract, but allow only the owner's aggregate release to read it.
      throw new HuvelaError('unsupported', { i18nKey: 'huvela.recruiting.insights.analytics.aggregateOnly' });
    },
  };
}

const slotSource: FactSourceRegistration = {
  ...common, code: 'recruiting.requisition_slot_fact', subject: 'requisition_slot', columns: { slot: key, cost_centre: key, date, state: code, fte: { role: 'quantity', type: 'number', dataClass: 'recruitment' } },
  async rows(ctx, input) {
    if (input.scope.kind !== 'organization' && input.scope.kind !== 'legal_entity') return [];
    const legalEntityId = input.scope.kind === 'legal_entity' ? Id.parse(input.scope.id) : null;
    if (!await covers(ctx, { capability: RECRUITING_INSIGHTS, classes: ['recruitment'], scope: legalEntityId ? { legalEntityIds: [legalEntityId] } : {} })) throw new HuvelaError('no_access');
    const scope = await grantScopes(ctx, RECRUITING_INSIGHTS);
    if (!scope) return [];
    const { from, until } = bounds(input.period);
    const confidential = ctx.tx.select({ id: openings.id }).from(openings).where(and(eq(openings.organizationId, requisitions.organizationId), eq(openings.requisitionId, requisitions.id), eq(openings.confidential, true)));
    const rows = await ctx.tx.select({ slot: slots.id, cost_centre: slots.costCentreId, at: events.at, state: events.kind, fte: slots.fte }).from(events)
      .innerJoin(slots, and(eq(slots.organizationId, events.organizationId), eq(slots.id, events.slotId)))
      .innerJoin(requisitions, and(eq(requisitions.organizationId, slots.organizationId), eq(requisitions.id, slots.requisitionId)))
      .where(and(eq(events.organizationId, ctx.organization.id), gte(events.at, from), lt(events.at, until), notExists(confidential),
        scope.where({ legalEntity: requisitions.legalEntityId, unit: requisitions.unitId }), legalEntityId ? eq(requisitions.legalEntityId, legalEntityId) : undefined));
    return rows.map(({ at, fte, ...row }) => ({ ...row, date: at.slice(0, 10), fte: Number(fte) }));
  },
};

export const recruitingFacts = [
  ...(['candidacy_fact', 'transition_fact', 'interview_fact', 'offer_fact'] as const).map(candidateSource),
  slotSource,
] as const;
