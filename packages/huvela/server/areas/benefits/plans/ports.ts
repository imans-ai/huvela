/**
 * Ports declared by operation group `plans` of the `benefits` area (pack ports, ports other modules
 * implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';
import type { Money } from '../../../kernel/quantities';
import { defineRuleParameter } from '../../../kernel/rules';

export const benefitValueParameters = {
  meal_daily_value: defineRuleParameter({ key: 'benefits.meal_daily_value', type: 'money', unit: 'per_day', labelKey: 'huvela.benefits.parameters.meal_daily_value' }),
  food_monthly_value: defineRuleParameter({ key: 'benefits.food_monthly_value', type: 'money', unit: 'per_month', labelKey: 'huvela.benefits.parameters.food_monthly_value' }),
  childcare_cap: defineRuleParameter({ key: 'benefits.childcare_cap', type: 'money', unit: 'per_month', labelKey: 'huvela.benefits.parameters.childcare_cap' }),
  childcare_max_age: defineRuleParameter({ key: 'benefits.childcare_max_age', type: 'integer', unit: 'month', labelKey: 'huvela.benefits.parameters.childcare_max_age' }),
} as const;

export type TransportShare = { amount: string; verdict: 'actual_cost' | 'salary_cap' } | { verdict: 'needs_review' };

export interface ContinuationReview {
  readonly modality: 'dismissed_without_cause' | 'retirement' | 'other' | 'unknown';
  readonly contribution: 'premium' | 'employer_paid' | 'copayment_only' | 'unknown';
  readonly months: number;
}

export type ContinuationDecision = { state: 'eligible'; months: number } | { state: 'not_applicable' | 'needs_review' };

export interface BenefitsRegulation {
  readonly profiles: Readonly<Record<string, { kind: string; deliveries: readonly string[] }>>;
  transportShare(monthlyBase: Money, cost: Money): TransportShare;
  continuation?(review: ContinuationReview): ContinuationDecision;
  readonly childcareMaxAgeMonths?: number;
}

export const benefitsRegulation = definePort<BenefitsRegulation>({ name: 'benefits.regulation', labelKey: 'huvela.benefits.regulation', statutory: false });
