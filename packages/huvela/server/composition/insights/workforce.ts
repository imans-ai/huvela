/**
 * Composition registration of operation group `workforce` of the `insights` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/insights.ts`, in the group order.
 */
import { budgetPlanLines, peopleBudgets, saveBudgetDraft, submitBudget } from '../../areas/compensation';
import { PLAN_CARD, PLAN_VIEW, WORKFORCE_VIEW, capacityFor, planCard } from '../../areas/insights';
import { registerWorkforceDemoBudget, registerWorkforceSources } from '../../areas/insights/ports';
import { workforceSlotFacts } from '../../areas/recruiting';
import { registerPlanCapacity } from '../../areas/recruiting/ports';
import { registerCapability } from '../../kernel/access';
import { defineTransactionState } from '../../kernel/http';
import { defineHomeCard, registerHomeCard } from '../../kernel/nav';

const state = defineTransactionState('insights.planHome', () => ({ data: null as ReturnType<typeof planCard> | null }));
const card = defineHomeCard({
  id: PLAN_CARD,
  order: 73,
  permission: PLAN_VIEW,
  async visible(ctx) {
    return (await (state.of(ctx).data ??= planCard(ctx, {}))) !== null;
  },
  data: ctx => state.of(ctx).data ??= planCard(ctx, {}),
});

export function register(): void {
  registerWorkforceSources({ plans: ctx => peopleBudgets(ctx, {}), lines: budgetPlanLines, slots: workforceSlotFacts });
  registerWorkforceDemoBudget(async (ctx, input) => {
    const draft = await saveBudgetDraft(ctx, input);
    const pending = await submitBudget(ctx, { versionId: draft.id }, { expectedVersion: draft.version });
    return { caseId: pending.approvalCaseId!, versionId: draft.id };
  });
  registerCapability(WORKFORCE_VIEW, { owner: 'insights', stages: ['worker'], self: 'none', manager: 'none' });
  registerPlanCapacity({ capacity: async (ctx, input) => (await capacityFor(ctx, input)).status });
  registerHomeCard(card);
}
