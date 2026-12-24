/**
 * The `br` Country Pack's rules for the `worktime.*` Rule Parameters, registered from the
 * `worktime` area's `arrangements` composition part, and the Statutory Dataset `worktime.limits`
 * they read (registered from the same part).
 *
 * - `worktime.overtime_premium` and `worktime.hour_bank_window` keep the dataset `rules.examples`
 *   and the precedence functions they had while the `rules` kernel declared them.
 * - Every other parameter reads `worktime.limits` and takes the precedence function of the bound
 *   the law gives it (`./domain/precedence.ts`).
 * - Parameters the law gives no value (the second overtime band and its premium, the bank balance
 *   cap, the standby rates: an exact third is not a decimal, and payroll applies art. 244 itself)
 *   resolve only from a Collective Agreement, an individual agreement or a Company Policy.
 *
 * Sources: the legal basis each dataset value names; not legal advice.
 */
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { type ParameterImplementation, implementRuleParameter } from '../../../kernel/rules/ports';
import { hourBankWindow, overtimePremium, worktimeParameters } from '../../../areas/worktime/ports';
import { br } from '../pack';
import {
  brRulesExamples, hourBankWindowPrecedence, hourBankWindowStatutory, overtimePremiumPrecedence, overtimePremiumStatutory,
} from '../rules';
import { BR_WORKTIME_LIMITS_2026, BR_WORKTIME_LIMITS_KEY, BR_WORKTIME_LIMITS_SOURCES, type BrWorktimeLimits } from './domain/limits-dataset';
import { limitPrecedence, limitStatutory } from './domain/precedence';

/** The legal values and limits of working time, append-only like every dataset. */
export const brWorktimeLimits = defineStatutoryDataset<BrWorktimeLimits>(br, {
  key: BR_WORKTIME_LIMITS_KEY,
  labelKey: 'huvela.pack.br.worktime.datasets.limits',
  versions: [
    {
      version: '2026.1',
      validFrom: '2017-11-11',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-06-30',
      sources: BR_WORKTIME_LIMITS_SOURCES,
      hash: 'sha256:b54e38d1f8137fd1b0f41966f64af85575f90a9049f04b1c100e5ef586c15d19',
      content: BR_WORKTIME_LIMITS_2026,
    },
  ],
});

const MOVED = new Set([overtimePremium.key, hourBankWindow.key]);

export const brWorktimeParameters: ParameterImplementation[] = [
  implementRuleParameter(br, overtimePremium, {
    dataset: brRulesExamples,
    statutory: overtimePremiumStatutory,
    precedence: overtimePremiumPrecedence,
  }),
  implementRuleParameter(br, hourBankWindow, {
    dataset: brRulesExamples,
    statutory: hourBankWindowStatutory,
    precedence: hourBankWindowPrecedence,
  }),
  ...worktimeParameters.filter(parameter => !MOVED.has(parameter.key)).map((parameter) => {
    const name = parameter.key.slice('worktime.'.length);
    const bound = BR_WORKTIME_LIMITS_2026.limits[name]?.bound ?? 'none';
    return implementRuleParameter<BrWorktimeLimits>(br, parameter, {
      dataset: brWorktimeLimits,
      statutory: limitStatutory(name),
      precedence: limitPrecedence(name, bound),
    });
  }),
];
