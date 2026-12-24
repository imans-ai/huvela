/**
 * Operation group `cost`'s part of the `compensation` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { saveLoadingAssumption } from './assumptions';
import { saveBudgetDraft, saveScenario } from './budget';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.people_budget.manage', 'huvela.compensation.configure', 'huvela.compensation_planning.read'] }, async (as) => {
      const legalEntityId = story.legalEntity('legal-entity:taruvel-industria').id;
      const lisbon = story.legalEntity('legal-entity:taruvel-europa').id;
      const year = Number(story.date({}).slice(0, 4));
      await saveLoadingAssumption(as, { legalEntityId: lisbon, from: story.date({ years: -1 }), name: 'Encargos previstos de Lisboa', currency: 'EUR', rate: '0.24', fixedMonthly: '85', paymentsPerYear: 14 });
      const lines = Array.from({ length: 12 }, (_, i) => LocalDate.parse(`${year}-${String(i + 1).padStart(2, '0')}-01`)).flatMap(month => [
        { legalEntityId, keyId: story.unit('unit:maintenance').id, month, currency: 'BRL', plannedFte: '6', kind: 'existing' as const, amount: '47000' },
        { legalEntityId, keyId: story.unit('unit:technology').id, month, currency: 'BRL', plannedFte: '5', kind: 'existing' as const, amount: '59000' },
        { legalEntityId, keyId: story.unit('unit:technology').id, month, currency: 'BRL', plannedFte: '1', kind: 'addition' as const, amount: null },
      ]);
      const base = await saveBudgetDraft(as, { year, name: 'Orçamento anual de pessoal', axis: 'unit', lines });
      await saveScenario(as, { versionId: base.id, name: 'Reajuste de 4%', meritRate: '0.04' }, { expectedVersion: base.version });
      await saveScenario(as, { versionId: base.id, name: 'Reajuste de 6%', meritRate: '0.06' }, { expectedVersion: base.version });
    });
  },
};
