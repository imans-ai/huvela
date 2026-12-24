/**
 * Composition registration of operation group `rewards` of the `compensation` area: wires its port
 * implementations, handlers, subscribers and jobs. Run at boot by
 * `server/composition/compensation.ts`, in the group order.
 */
import { elementByCode, payFacts } from '../../areas/pay';
import { choiceOffers, requestChoiceEnrolment, rewardBenefitCosts } from '../../areas/benefits';
import { registerBenefitChoiceAdapters, registerBenefitCost, registerRewardPay } from '../../areas/compensation/ports';
import { OWN_CHOICES, TOTAL_REWARD_PERMISSION, electionKind, lifeEventKind, onWindowDeadline, programKind, statementKind, windowDeadline, windowKind } from '../../areas/compensation';
import { registerCapability } from '../../kernel/access';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { Money } from '../../kernel/quantities';
import { registerWorkHandler } from '../../kernel/scheduler';
import { brBenefitChoice, brRewardPayBasis } from '../../packs/br/compensation/rewards';
import { genericBenefitChoice, genericRewardPayBasis } from '../../packs/generic/compensation/rewards';

export function register(): void {
  registerCapability(TOTAL_REWARD_PERMISSION, { owner: 'compensation', self: 'read', manager: 'none' });
  registerCapability(OWN_CHOICES, { owner: 'compensation', self: 'write', manager: 'none' });
  for (const kind of [electionKind, lifeEventKind, programKind, statementKind, windowKind]) subjectKinds.register(kind, 'compensation');
  registerPortImplementation(brRewardPayBasis, genericRewardPayBasis, brBenefitChoice, genericBenefitChoice);
  registerWorkHandler(windowDeadline, onWindowDeadline);
  registerBenefitCost(rewardBenefitCosts);
  registerBenefitChoiceAdapters(async (ctx, { relationshipId, on }) => (await choiceOffers(ctx, { relationshipId, date: on })).flatMap(({ plan, eligible, quoteToken }) =>
    plan.terms.options.map((option) => {
      const reason = !eligible
        ? 'not_eligible'
        : plan.terms.mode === 'hr_only'
          ? 'hr_only'
          : plan.kind === 'transport' || !Money.parse(option.employee, plan.terms.currency).isZero() ? 'acceptance_required' : undefined;
      return { planId: plan.id, option: option.code, name: option.name, category: plan.kind, eligible: !reason, reason, quoteToken };
    })), async (ctx, { relationshipId, on, offers, key }) => {
    const rows = [];
    // Consistent plan lock order for elections from concurrent windows.
    for (const offer of [...offers].sort((a, b) => a.planId.localeCompare(b.planId))) {
      rows.push(await requestChoiceEnrolment(ctx, { relationshipId, date: on, planId: offer.planId, option: offer.option,
        quoteToken: offer.quoteToken, channelRef: key }));
    }
    return { state: rows.every(row => row.requestState === 'approved') ? 'enrolled' : 'action_required', references: rows.map(row => row.id) };
  });
  registerRewardPay(async (ctx, { relationshipIds, on }) => {
    const facts = await payFacts(ctx, { relationshipIds, from: on, to: on });
    const codes = new Set([...facts.values()].flatMap(fact => fact.fixedComponents.map(line => line.elementCode)));
    const elements = new Map(await Promise.all([...codes].map(async code => [code, await elementByCode(ctx, code)] as const)));
    return new Map([...facts].map(([id, fact]) => {
      const base = fact.segments.at(-1);
      return [id, {
        base: base?.amount != null && base.currency ? { amount: base.amount, currency: base.currency, unit: base.payUnit } : null,
        fixed: fact.fixedComponents.map((line) => {
          const element = elements.get(line.elementCode);
          return {
            amount: line.amount, currency: line.currency, unit: line.payUnit,
            ...(element?.labelKey ? { labelKey: element.labelKey } : {}),
            ...(element ? { names: element.names } : {}),
          };
        }),
        fixedKnown: fact.fixedComponentsKnown,
      }];
    }));
  });
}
