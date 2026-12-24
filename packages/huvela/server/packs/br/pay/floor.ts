/**
 * The Brazil pack's rules for the Rule Parameter `pay.salary_floor`: the national minimum wage is
 * the statutory candidate, and a Collective Agreement clause or a Company Policy row may set a
 * higher floor for a Job, a function or an hours band (an agreement floor below the minimum wage
 * never binds: the highest candidate is the floor). Sources: CF art. 7, IV and V; CLT art. 611-A.
 * Not legal advice.
 *
 * A floor is a lower bound every source sets for itself, so the sources do not override one
 * another: the highest value governs, and two equal values from different sources resolve to the
 * first (the law, then the agreement). A clause that could not be typed forces review.
 */
import { salaryFloor } from '../../../areas/pay/ports';
import { type Candidate, type PrecedenceDecision, type PrecedenceInput, compareRuleValues, implementRuleParameter } from '../../../kernel/rules/ports';
import { br } from '../pack';
import { type MinimumWageContent, brMinimumWage } from './datasets/minimum-wage';

/** The statutory candidate: the minimum wage in force. */
export function minimumWageStatutory(content: MinimumWageContent) {
  return { value: { amount: content.monthly.amount, currency: content.monthly.currency, unit: 'per_month' as const }, reference: content.reference, facts: { weeklyHours: content.weeklyHours } };
}

/** The highest of the candidates that carry a value; `null` when a candidate could not be typed. */
export function highestFloor(candidates: readonly Candidate[]): PrecedenceDecision {
  if (candidates.some(candidate => candidate.value === null)) {
    return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.untyped_candidate', floorChecks: [] };
  }
  let winner = candidates[0]!;
  for (const candidate of candidates.slice(1)) {
    const order = compareRuleValues('money', candidate.value!, winner.value!);
    if (order === null) return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.unit_mismatch', floorChecks: [] };
    if (order > 0) winner = candidate;
  }
  return { status: 'resolved', winner: winner.id, floorChecks: [] };
}

export function salaryFloorPrecedence(input: PrecedenceInput<MinimumWageContent>): PrecedenceDecision {
  return highestFloor(input.candidates);
}

/** The Brazilian floor: the minimum wage, raised by an agreement or a policy. */
export const brSalaryFloor = implementRuleParameter(br, salaryFloor, {
  dataset: brMinimumWage,
  statutory: minimumWageStatutory,
  precedence: salaryFloorPrecedence,
});
