/**
 * The Brazil Country Pack's implementation of the `benefits.regulation` port.
 */
import { type BenefitsRegulation, benefitValueParameters, benefitsRegulation } from '../../../areas/benefits/ports';
import { implementPort } from '../../../kernel/country/ports';
import { type PrecedenceInput, type PrecedenceDecision, implementRuleParameter } from '../../../kernel/rules/ports';
import { br } from '../pack';
import { brTransportShare } from '../pay/statutory';

const rules: BenefitsRegulation = {
  profiles: {
    transport_voucher: { kind: 'transport', deliveries: ['card', 'provider', 'in_kind'] },
    internship_transport: { kind: 'transport', deliveries: ['card', 'provider', 'reimbursement', 'in_kind'] },
    meal_pat: { kind: 'meal', deliveries: ['card', 'provider', 'in_kind'] },
    food_pat: { kind: 'food', deliveries: ['card', 'provider', 'in_kind'] },
    meal_non_pat: { kind: 'meal', deliveries: ['card', 'provider', 'in_kind'] },
    food_non_pat: { kind: 'food', deliveries: ['card', 'provider', 'in_kind'] },
    childcare_reimbursement: { kind: 'childcare', deliveries: ['reimbursement'] },
    health_continuation: { kind: 'health', deliveries: ['provider'] },
  },
  transportShare: brTransportShare,
  // Lei 14.457 art. 2 II; compliance-br/beneficios-e-remuneracao-indireta.md §3.5.
  childcareMaxAgeMonths: 71,
  // Lei 9.656 arts. 30–31; compliance-br/beneficios-e-remuneracao-indireta.md §3.4.
  continuation({ modality, contribution, months }) {
    if (modality === 'unknown' || modality === 'other' || contribution === 'unknown' || contribution === 'copayment_only') return { state: 'needs_review' };
    if (contribution === 'employer_paid') return { state: 'not_applicable' };
    if (months <= 0 || modality === 'retirement' || (months > 18 && months < 72 && months % 3 !== 0)) return { state: 'needs_review' };
    return { state: 'eligible', months: Math.max(6, Math.min(24, Math.floor(months / 3))) };
  },
};

export const brBenefitsRegulation = implementPort(br, benefitsRegulation, rules);

/** A collective obligation is not displaced by a Company Policy; competing values need review. */
function precedence(input: PrecedenceInput): PrecedenceDecision {
  const collective = input.candidates.filter(candidate => candidate.source === 'collective_agreement');
  const candidates = collective.length ? collective : input.candidates.filter(candidate => candidate.source === 'company_policy');
  const [first] = candidates;
  if (!first || candidates.some(candidate => candidate.value === null)) return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.untyped_candidate', floorChecks: [] };
  if (new Set(candidates.map(candidate => JSON.stringify(candidate.value))).size > 1) return { status: 'conflict', between: candidates.map(candidate => candidate.id), floorChecks: [] };
  return { status: 'resolved', winner: first.id, floorChecks: [] };
}

export const brBenefitValueRules = Object.values(benefitValueParameters).map(parameter => implementRuleParameter(br, parameter, { precedence }));
