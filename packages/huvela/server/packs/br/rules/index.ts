/**
 * The `br` Country Pack's Statutory Dataset `rules.examples`, registered from the rules module's
 * composition file, and the precedence functions of the overtime premium and the hour-bank
 * compensation window that read it. The parameters are `worktime`'s: the pack's `worktime/` part
 * binds them (`../worktime/parameters.ts`). Sources: CLT, arts. 59, 611-A, 611-B and 620; not legal
 * advice.
 */
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { br } from '../pack';
import { BR_RULES_EXAMPLES_2017, BR_RULES_EXAMPLES_KEY, BR_RULES_EXAMPLES_SOURCES, type BrRulesExamples } from './domain/examples-dataset';

/** The legal values and limits of the example parameters, append-only like every dataset. */
export const brRulesExamples = defineStatutoryDataset<BrRulesExamples>(br, {
  key: BR_RULES_EXAMPLES_KEY,
  labelKey: 'huvela.pack.br.rules.datasets.examples',
  versions: [
    {
      version: '2017.1',
      validFrom: '2017-11-11',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: BR_RULES_EXAMPLES_SOURCES,
      hash: 'sha256:dca9f75edf6dd612e7c7abc8855d981b1b7fb929b11c0a7dae1aa34204ea3b68',
      content: BR_RULES_EXAMPLES_2017,
    },
  ],
});

export { hourBankWindowPrecedence, hourBankWindowStatutory, overtimePremiumPrecedence, overtimePremiumStatutory } from './domain/precedence';
