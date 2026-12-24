import type { DemoSeed } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { recordIndicatorReading, saveIndicator } from './indicators';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const owner = { kind: 'organization' } as const;
    const cadence = 'monthly' as const;
    const indicators = [
      { code: 'receita-brl', name: 'Receita líquida consolidada', kind: 'currency', currency: 'BRL', direction: 'higher_better' },
      { code: 'taxa-refugo', name: 'Taxa de refugo', kind: 'percentage', direction: 'lower_better' },
      { code: 'receita-eur', name: 'Receita da operação europeia', kind: 'currency', currency: 'EUR', direction: 'higher_better' },
    ] as const;
    for (const [index, input] of indicators.entries()) {
      const indicator = await saveIndicator(ctx, { ...input, owner, cadence }, { idempotencyKey: `demo:indicator:${input.code}` });
      for (let month = 0; month < 12; month += 1) {
        const observedOn = LocalDate.addMonths(story.anchor, month - 11);
        const value = index === 1 ? ((53 - month) / 10).toFixed(1) : String((index === 0 ? 15000000 : 600000) + month * 45000);
        await recordIndicatorReading(ctx, { indicatorId: indicator.id, observedOn, value, source: { kind: 'manual', ref: 'monthly' } }, { idempotencyKey: `demo:indicator:${input.code}:${observedOn}` });
      }
    }
  },
};
