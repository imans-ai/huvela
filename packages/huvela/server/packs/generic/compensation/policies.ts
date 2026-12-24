/**
 * The `generic` Country Pack's rules for compensation's policy Rule Parameters: the law sets none
 * of them, so they resolve only from an Organization's own sources (a Company Policy, a Collective
 * Agreement clause, an individual agreement). Registered from the `compensation` area's
 * `structures` composition part.
 */
import { type PrecedenceDecision, type PrecedenceInput, implementRuleParameter } from '../../../kernel/rules/ports';
import { COMPENSATION_POLICIES } from '../../../areas/compensation/ports';
import { generic } from '../pack';

/**
 * One source, or several that agree, resolve; sources that disagree (a Company Policy and an
 * agreement clause with different values) are a conflict for a person, because the pack cannot
 * rank an Organization's own policies. There is no statutory value and no floor.
 */
function organizationPoliciesOnly(input: PrecedenceInput): PrecedenceDecision {
  if (input.candidates.some(candidate => candidate.value === null)) {
    return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.untyped_candidate', floorChecks: [] };
  }
  const values = new Set(input.candidates.map(candidate => JSON.stringify(candidate.value)));
  if (values.size > 1) return { status: 'conflict', between: input.candidates.map(candidate => candidate.id), floorChecks: [] };
  return { status: 'resolved', winner: input.candidates[0]!.id, floorChecks: [] };
}

export const genericCompensationPolicies = COMPENSATION_POLICIES.map(parameter => implementRuleParameter(generic, parameter, { precedence: organizationPoliciesOnly }));
