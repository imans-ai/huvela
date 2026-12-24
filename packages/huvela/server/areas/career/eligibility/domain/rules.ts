import { z } from 'zod';
import { LocalDate } from '../../../../kernel/time';

const months = z.number().int().min(1).max(600);
const kinds = z.enum(['employee', 'intern', 'officer', 'contractor', 'external_worker']);
const rule = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('job_months'), months }).strict(),
  z.object({ kind: z.literal('organization_months'), months }).strict(),
  z.object({ kind: z.literal('trial_over') }).strict(),
  z.object({ kind: z.literal('relationship_kinds'), kinds: z.array(kinds).min(1).max(5) }).strict(),
  z.object({ kind: z.literal('same_legal_entity') }).strict(),
  z.object({ kind: z.literal('not_under_notice') }).strict(),
]);
export const eligibilityRulesInput = z.object({ rules: z.array(rule).max(6).refine(rows => new Set(rows.map(({ kind }) => kind)).size === rows.length) });
export type EligibilityRule = z.output<typeof rule>;
export type RuleKind = EligibilityRule['kind'];

export interface EligibilityFacts {
  date: LocalDate;
  serviceFrom: LocalDate;
  jobFrom: LocalDate | null;
  kind: z.output<typeof kinds>;
  sameLegalEntity: boolean;
  trialOver: boolean | null;
  underNotice: boolean | null;
}

function valueOf(rule: EligibilityRule, facts: EligibilityFacts): boolean | null {
  switch (rule.kind) {
    case 'job_months': return facts.jobFrom === null ? null : LocalDate.addMonths(facts.jobFrom, rule.months) <= facts.date;
    case 'organization_months': return LocalDate.addMonths(facts.serviceFrom, rule.months) <= facts.date;
    case 'trial_over': return facts.trialOver;
    case 'relationship_kinds': return rule.kinds.includes(facts.kind);
    case 'same_legal_entity': return facts.sameLegalEntity;
    case 'not_under_notice': return facts.underNotice === null ? null : !facts.underNotice;
  }
}

export function evaluateRules(rules: readonly EligibilityRule[], facts: EligibilityFacts) {
  return rules.map((rule) => {
    const result = valueOf(rule, facts);
    const met = result === null ? 'unknown' : result ? 'yes' : 'no';
    return { rule: rule.kind, met, text: `huvela.career_eligibility.${met}.${rule.kind}`, ...('months' in rule ? { months: rule.months } : {}) } as const;
  });
}
