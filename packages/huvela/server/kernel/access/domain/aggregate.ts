/**
 * Aggregate reads (ADR 0161), as pure functions.
 *
 * An aggregate is read on one of two bases, never both in one evaluation:
 *
 * - **row level**: the rules that carry the capability and every class of the facts row-level, as
 *   for a read of the rows themselves;
 * - **aggregate**: one Grant carrying the capability and the Metric's **Aggregate Entitlement**,
 *   over its population, without the row-level class. Grants are never combined: the evaluation
 *   runs over one Grant's population.
 *
 * A scope (a Standard Scope: the Organization, Legal Entities, units with their descendants) is
 * covered by a rule when one Grant's population holds all of it. The derived rules (self, reporting
 * line) never cover a scope, and a Grant that leaves its holder's line out never does either.
 * Containment is decided on what the Grant names: a unit is covered when the Grant names it, a
 * Legal Entity when the Grant names it or every one. A Grant naming a parent unit does not cover a
 * scope named by its child unit, which errs on the side of refusing. An area Grant over a
 * population kind never covers a scope.
 */
import type { Id } from '../../ids';
import type { Instant } from '../../time';
import type { DataClass } from '../index';
import { type AllowedBy, type CandidateRule, type GrantFacts, type RulePopulation, grantCarries, grantInForce, grantPopulation, needsAcceptance } from './rules';

/** A Standard Scope as access reads it; absent or null parts mean every Legal Entity, every unit. */
export interface AccessScope {
  readonly legalEntityIds?: readonly Id[] | null;
  readonly unitIds?: readonly Id[] | null;
}

/** How an aggregate is read: over rows the reader may read, or under an Aggregate Entitlement. */
export type AggregateBasis = 'row_level' | 'aggregate';

const within = (named: readonly Id[] | null, asked: readonly Id[] | null | undefined): boolean => {
  if (named === null) return true;
  if (!asked || asked.length === 0) return false;
  return asked.every(id => named.includes(id));
};

/** Whether one rule's population holds the whole scope. */
export function populationCovers(population: RulePopulation, scope: AccessScope): boolean {
  // An area Grant covers the people its area assigns, never a whole Standard Scope.
  if (population.kind !== 'grant' || population.excludeOwnLine || population.populationKind) return false;
  return within(population.legalEntityIds, scope.legalEntityIds) && within(population.unitIds, scope.unitIds);
}

/** The rules that carry every class row-level. */
export function rowLevelRules(candidates: readonly CandidateRule[], classes: readonly DataClass[]): CandidateRule[] {
  return candidates.filter(rule => classes.every(item => rule.classes.includes(item)));
}

export interface EntitlementRequest {
  /** The capability the read uses (the engine's own). */
  readonly capability: string;
  /** The Aggregate Entitlement the Metric declares. */
  readonly entitlement: string;
  readonly can: (code: string) => boolean;
  readonly grants: readonly GrantFacts[];
  readonly acceptedGrantIds?: readonly Id[];
  readonly now: Instant;
}

/**
 * The Grants that carry the capability and the entitlement together, by id: in force, accepted
 * where they need it, and never break-glass (which carries no aggregate code). Both codes must be
 * Host Permissions of the session.
 */
export function entitlementGrants(request: EntitlementRequest): GrantFacts[] {
  if (!request.can(request.capability) || !request.can(request.entitlement)) return [];
  return request.grants
    .filter(grant => grant.kind !== 'break_glass' && grantInForce(grant, request.now))
    .filter(grant => !needsAcceptance(grant) || (request.acceptedGrantIds ?? []).includes(grant.id))
    .filter(grant => grantCarries(grant, request.capability) && (grant.aggregateEntitlements ?? []).includes(request.entitlement))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The one rule a scope is opened under: a Grant carrying every class row-level over the whole
 * scope, else one carrying the entitlement over it; null when none does.
 */
export function coveringRule(input: {
  readonly rowLevel: readonly CandidateRule[];
  readonly entitled: readonly GrantFacts[];
  readonly scope: AccessScope;
}): { readonly basis: AggregateBasis; readonly allowedBy: AllowedBy } | null {
  const row = input.rowLevel.find(rule => populationCovers(rule.population, input.scope));
  if (row) return { basis: 'row_level', allowedBy: row.allowedBy };
  const grant = input.entitled.find(item => populationCovers(grantPopulation(item), input.scope));
  if (grant) return { basis: 'aggregate', allowedBy: { grantId: grant.id } };
  return null;
}
