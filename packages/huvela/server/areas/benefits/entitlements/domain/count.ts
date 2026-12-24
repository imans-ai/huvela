import type { LocalDate } from '../../../../kernel/time';
import type { COUNTING_RULES, DAY_EXCLUSIONS } from '../../plans/terms';

type Exclusion = typeof DAY_EXCLUSIONS[number];
export type CountRule = typeof COUNTING_RULES[number];

export interface BenefitDay {
  readonly date: LocalDate;
  readonly working: boolean;
  readonly presential: boolean;
  readonly exclusions: readonly Exclusion[];
}

export function countBenefitDays(rule: CountRule, days: readonly BenefitDay[], exclusions: readonly Exclusion[]) {
  if (rule === 'manual') return null;
  const dates = [...new Set(days.filter((day) => {
    if (day.exclusions.some(code => exclusions.includes(code))) return false;
    if (rule === 'planned_working_days') return day.working;
    if (rule === 'planned_presential_days') return day.working && day.presential;
    return true;
  }).map(day => day.date))].sort();
  return { quantity: rule === 'fixed_monthly' && dates.length > 0 ? 1 : dates.length, dates };
}
