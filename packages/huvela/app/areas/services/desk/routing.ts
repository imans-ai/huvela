/**
 * The routing editor's state, as pure functions: each rule is edited as one condition (an
 * Establishment, a Legal Entity or a country) and the Desk it names. A stored rule with several
 * conditions keeps them all until it is edited.
 */
import type { RoutingCondition } from './worklist-types';

export const RULE_KINDS = ['establishment', 'legal_entity', 'country'] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

export interface RuleState {
  kind: RuleKind;
  value: string;
  desk: string;
  /** The stored conditions, kept while the rule is not edited. */
  when: RoutingCondition | null;
}

/** The kind of condition the editor shows for a stored rule. */
export function ruleKindOf(when: RoutingCondition): RuleKind {
  if (when.establishmentId) return 'establishment';
  if (when.legalEntityId) return 'legal_entity';
  return 'country';
}

export function stateOf(rule: { readonly when: RoutingCondition; readonly desk: string }): RuleState {
  const kind = ruleKindOf(rule.when);
  const value = kind === 'establishment' ? rule.when.establishmentId : kind === 'legal_entity' ? rule.when.legalEntityId : rule.when.country;
  const several = Object.values(rule.when).filter(item => typeof item === 'string' && item !== '').length > 1;
  return { kind, value: value ?? '', desk: rule.desk, when: several ? rule.when : null };
}

/** The condition of an edited rule. */
export function conditionOf(state: RuleState): RoutingCondition {
  if (state.when) return state.when;
  if (state.kind === 'establishment') return { establishmentId: state.value };
  if (state.kind === 'legal_entity') return { legalEntityId: state.value };
  return { country: state.value.trim().toUpperCase() };
}

/** What the routing route takes. */
export function rulesInputOf(states: readonly RuleState[]): { when: RoutingCondition; desk: string }[] {
  return states.map(state => ({ when: conditionOf(state), desk: state.desk }));
}

/** Moves a rule one place up (`-1`) or down (`1`); the order decides which rule applies. */
export function moved<T>(list: readonly T[], index: number, step: -1 | 1): T[] {
  const target = index + step;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const out = [...list];
  const [item] = out.splice(index, 1);
  out.splice(target, 0, item as T);
  return out;
}
