/**
 * Composition registration of operation group `cost` of the `compensation` area: wires its port
 * implementations, handlers, subscribers and jobs. Run at boot by
 * `server/composition/compensation.ts`, in the group order.
 */
import { registerCapability } from '../../kernel/access';
import { registerRequestType } from '../../kernel/approvals';
import { registerPortImplementation } from '../../kernel/country';
import { type Id, subjectKinds } from '../../kernel/ids';
import { assumptionKind, budgetVersionKind, costSnapshotKind, payFacts, peopleBudgetRequestType, registerCostSources } from '../../areas/compensation';
import { employerSettings } from '../../areas/pay';
import { balances } from '../../areas/time-off';
import { HuvelaError } from '../../kernel/errors';
import { Money, Rate, Ratio, roundingPolicy } from '../../kernel/quantities';
import { LocalDate } from '../../kernel/time';
import { brEmployerCost } from '../../packs/br/compensation/employer-cost';
import { genericEmployerCost } from '../../packs/generic/compensation/employer-cost';

export function register(): void {
  for (const kind of [assumptionKind, budgetVersionKind, costSnapshotKind]) subjectKinds.register(kind, 'compensation');
  registerCapability('huvela.people_budget_plan.view', { owner: 'compensation', self: 'none', manager: 'none' });
  registerCapability('huvela.people_budget_plan.manage', { owner: 'compensation', self: 'none', manager: 'none' });
  registerRequestType(peopleBudgetRequestType);
  registerPortImplementation(brEmployerCost, genericEmployerCost);
  registerCostSources({
    async leaveFacts(ctx, { relationshipIds, on }) {
      const pay = payFacts();
      if (pay.status !== 'supported') return [];
      const base = await pay.port.basePay(ctx, { relationshipIds, from: on, to: on });
      const daysInMonth = LocalDate.daysBetween(LocalDate.startOfMonth(on), LocalDate.endOfMonth(on)) + 1;
      const amounts = [];
      for (const relationshipId of relationshipIds) {
        const segment = base.get(relationshipId)?.find(row => row.from <= on && (row.to === null || row.to >= on));
        if (!segment?.currency || segment.basis === 'hourly' || segment.arrangement === 'commission_only') continue;
        const reading = await balances(ctx, { relationshipId, asOf: on }).catch((error: unknown) => {
          if (HuvelaError.is(error) && (error.code === 'no_access' || error.code === 'no_permission')) return null;
          throw error;
        });
        const vacation = reading?.types.filter(type => type.category === 'vacation') ?? [];
        if (!vacation.length || vacation.some(type => type.status !== 'known' || type.unit !== 'calendar_days')) continue;
        const lots = vacation.flatMap(type => type.lots).filter(lot => lot.earnFrom <= on);
        if (!lots.length || lots.some(lot => lot.state === 'needs_review')) continue;
        let days = Rate.zero;
        const pins = [];
        for (const lot of lots) {
          if (lot.state === 'forfeited' || lot.state === 'expired' || lot.state === 'closed') continue;
          // Scheduled leave is still a liability until taken. Working-day and hourly balances
          // need their own valuation rule; this is a planning estimate, not a statutory provision.
          const unused = Rate.parse(lot.balance).plus(Rate.parse(lot.scheduled));
          if (unused.compare(Rate.zero) > 0) days = days.plus(unused);
          pins.push(lot.id);
        }
        const perDay = Ratio.of(1, daysInMonth * (segment.basis === 'annual' ? 12 : 1));
        const amount = Money.parse(segment.amount, segment.currency).times(perDay).times(days)
          .round(roundingPolicy({ point: 'accrued_vacation_estimate', scale: 18, mode: 'half_even' })).toDecimalString();
        amounts.push({ relationshipId, from: on, to: on, amount, currency: segment.currency, component: 'accrued_vacation', pin: JSON.stringify([segment.movementId, ...pins]) });
      }
      return amounts;
    },
    async employerFacts(ctx, { legalEntityId, on, asKnownAt }) {
      const rows = await employerSettings(ctx, { legalEntityId, date: on, ...(asKnownAt ? { asKnownAt } : {}) });
      const establishments = new Map<Id, Readonly<Record<string, string | boolean>>>();
      for (const row of rows) if (row.scope === 'establishment') establishments.set(row.subjectId, row.packData);
      return { entity: rows.find(row => row.scope === 'legal_entity')?.packData ?? {}, establishments, pins: rows.map(row => `${row.subjectId}:${row.from}`) };
    },
  });
}
