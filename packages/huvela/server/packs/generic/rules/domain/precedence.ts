/**
 * The `generic` pack's precedence for customer-defined Rule Parameters (ADR 0005): it knows no law,
 * so it sets no statutory value and checks no floor. One source, or several that agree, resolve;
 * sources that disagree are a conflict for a person, because the pack cannot rank them.
 */
import type { PrecedenceDecision, PrecedenceInput } from '../../../../kernel/rules';

/** Equal for equal values in normal wire form, money included (its fields come in a fixed order). */
const valueKey = (value: PrecedenceInput['candidates'][number]['value']) => (typeof value === 'object' ? JSON.stringify(value) : String(value));

export function customerSourcesOnly(input: PrecedenceInput): PrecedenceDecision {
  if (input.candidates.some(candidate => candidate.value === null)) {
    return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.untyped_candidate', floorChecks: [] };
  }
  const values = new Set(input.candidates.map(candidate => valueKey(candidate.value)));
  if (values.size > 1) return { status: 'conflict', between: input.candidates.map(candidate => candidate.id), floorChecks: [] };
  return { status: 'resolved', winner: input.candidates[0]!.id, floorChecks: [] };
}
