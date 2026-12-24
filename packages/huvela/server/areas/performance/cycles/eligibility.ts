/**
 * Cycle eligibility: a cycle keeps its own rule record over the typed relationship predicates of
 * `people-port`, with explicit inclusions and exclusions by relationship and an admission
 * cut-off, and says why each relationship is in or out. Pure.
 *
 * - Every predicate must hold for the relationship on the reference date (an unknown fact matches
 *   nothing); the matched predicate kinds are what the review stores.
 * - An inclusion takes a relationship in whatever the predicates say (`included`); an exclusion
 *   takes it out (`excluded`); a relationship cannot be in both.
 * - Admitted after the cut-off: out (`admitted_after`).
 * - Warnings on an included relationship: `no_user_account` (reviewed with `self` not available),
 *   `no_reviewing_manager` (nobody manages it, or it manages itself: HR assigns).
 * - The population hash is over the included relationship ids, so `launchCycle` can refuse a
 *   population that changed since the preview.
 */
import { createHash } from 'node:crypto';
import { type RelationshipFacts, type RelationshipPredicate, relationshipMatches } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';

export const POPULATION_WARNINGS = ['no_user_account', 'no_reviewing_manager'] as const;
export type PopulationWarning = (typeof POPULATION_WARNINGS)[number];

export const EXCLUSION_REASONS = ['excluded', 'admitted_after', 'not_in_force'] as const;
export type PopulationExclusion = (typeof EXCLUSION_REASONS)[number];

export interface EligibilityRule {
  readonly predicates: readonly RelationshipPredicate[];
  readonly admittedOnOrBefore: LocalDate | null;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
}

export interface Candidate {
  readonly facts: RelationshipFacts;
  readonly hasUserAccount: boolean;
  /** The manager's relationship and Person on the reference date; `null`: nobody. */
  readonly manager: { readonly relationshipId: string; readonly personId: string } | null;
}

export interface IncludedEntry {
  readonly relationshipId: string;
  readonly personId: string;
  readonly legalEntityId: string;
  /** The predicate kinds that matched, or `included` for an explicit inclusion. */
  readonly matched: readonly string[];
  readonly warnings: readonly PopulationWarning[];
  readonly manager: Candidate['manager'];
}

export interface ExcludedEntry {
  readonly relationshipId: string;
  readonly personId: string;
  readonly reason: PopulationExclusion;
}

export interface Population {
  readonly included: readonly IncludedEntry[];
  readonly excluded: readonly ExcludedEntry[];
  readonly hash: string;
}

/** The rule's problem, if any: a relationship both included and excluded. */
export function ruleProblem(rule: EligibilityRule): 'included_and_excluded' | null {
  const excluded = new Set(rule.exclude);
  return rule.include.some(id => excluded.has(id)) ? 'included_and_excluded' : null;
}

export const populationHash = (relationshipIds: readonly string[]): string =>
  createHash('sha256').update([...relationshipIds].sort().join(',')).digest('hex');

/**
 * The population of a rule among the candidates (every relationship in force on the reference date,
 * and the explicitly included ones), with reasons and warnings, in the candidates' order.
 */
export function evaluatePopulation(rule: EligibilityRule, candidates: readonly Candidate[], on: LocalDate): Population {
  const included: IncludedEntry[] = [];
  const excluded: ExcludedEntry[] = [];
  const include = new Set(rule.include);
  const exclude = new Set(rule.exclude);
  for (const candidate of candidates) {
    const { facts } = candidate;
    const base = { relationshipId: facts.relationshipId, personId: facts.personId };
    if (exclude.has(facts.relationshipId)) {
      excluded.push({ ...base, reason: 'excluded' });
      continue;
    }
    const inForce = facts.start <= on && (facts.end === null || facts.end >= on);
    if (!inForce) {
      if (include.has(facts.relationshipId)) excluded.push({ ...base, reason: 'not_in_force' });
      continue;
    }
    let matched: string[];
    if (include.has(facts.relationshipId)) {
      matched = ['included'];
    }
    else {
      if (!relationshipMatches(rule.predicates, facts, on)) continue;
      if (rule.admittedOnOrBefore !== null && facts.start > rule.admittedOnOrBefore) {
        excluded.push({ ...base, reason: 'admitted_after' });
        continue;
      }
      matched = rule.predicates.map(predicate => predicate.kind);
    }
    const warnings: PopulationWarning[] = [];
    if (!candidate.hasUserAccount) warnings.push('no_user_account');
    if (candidate.manager === null || candidate.manager.personId === facts.personId) warnings.push('no_reviewing_manager');
    included.push({ ...base, legalEntityId: facts.legalEntityId, matched, warnings, manager: candidate.manager?.personId === facts.personId ? null : candidate.manager });
  }
  return { included, excluded, hash: populationHash(included.map(entry => entry.relationshipId)) };
}
