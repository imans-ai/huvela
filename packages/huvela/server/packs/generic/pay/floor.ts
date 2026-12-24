/**
 * The `generic` pack's rules for the Rule Parameter `pay.salary_floor`: it knows no law, so no
 * statutory floor exists; a floor is whatever the customer's own sources set (a Company Policy row),
 * the highest of them. With none, the floor is simply not compared.
 */
import { salaryFloor } from '../../../areas/pay/ports';
import { type Candidate, type PrecedenceDecision, type PrecedenceInput, compareRuleValues, implementRuleParameter } from '../../../kernel/rules/ports';
import { generic } from '../pack';

function highest(candidates: readonly Candidate[]): PrecedenceDecision {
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

export const genericSalaryFloor = implementRuleParameter(generic, salaryFloor, {
  precedence: (input: PrecedenceInput) => highest(input.candidates),
});
