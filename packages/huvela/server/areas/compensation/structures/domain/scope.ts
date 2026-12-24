/**
 * Which Pay Structure applies: among the structures whose scope contains the relationship's Legal
 * Entity, Establishment, Work Location and kind on the date, the one whose scope is contained in
 * all the others wins. Specificity is containment, never a count of matched selectors; two
 * structures that may both apply and neither contains the other are ambiguous, and publishing is
 * refused while that is so. Pure.
 */
import type { ScopeKind, StructureScope } from '../schema';

/** Where a person (or a proposed hire) works on the date. An unknown element matches only "any". */
export interface Placement {
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly workLocationId: string | null;
  readonly kind: string;
}

const DEFAULT_KINDS: readonly ScopeKind[] = ['employee'];

/** The kinds a scope covers; an empty list means employees only. */
export const kindsOf = (scope: StructureScope): readonly string[] => (scope.kinds.length === 0 ? DEFAULT_KINDS : scope.kinds);

const within = (list: readonly string[], value: string | null): boolean => list.length === 0 || (value !== null && list.includes(value));

/** Whether a scope contains a placement. */
export function covers(scope: StructureScope, placement: Placement): boolean {
  return scope.legalEntityIds.includes(placement.legalEntityId)
    && within(scope.establishmentIds, placement.establishmentId)
    && within(scope.workLocationIds, placement.workLocationId)
    && kindsOf(scope).includes(placement.kind);
}

/** `inner ⊆ outer` on one dimension, where an empty list is "any". */
const subset = (inner: readonly string[], outer: readonly string[]): boolean =>
  outer.length === 0 || (inner.length > 0 && inner.every(value => outer.includes(value)));

/** Whether every placement `inner` covers is also covered by `outer`. */
export function containedIn(inner: StructureScope, outer: StructureScope): boolean {
  return subset(inner.legalEntityIds, outer.legalEntityIds)
    && subset(inner.establishmentIds, outer.establishmentIds)
    && subset(inner.workLocationIds, outer.workLocationIds)
    && kindsOf(inner).every(kind => kindsOf(outer).includes(kind));
}

const meets = (a: readonly string[], b: readonly string[]): boolean => a.length === 0 || b.length === 0 || a.some(value => b.includes(value));

/** Whether some placement could be covered by both scopes. */
export function overlaps(a: StructureScope, b: StructureScope): boolean {
  return a.legalEntityIds.some(id => b.legalEntityIds.includes(id))
    && meets(a.establishmentIds, b.establishmentIds)
    && meets(a.workLocationIds, b.workLocationIds)
    && kindsOf(a).some(kind => kindsOf(b).includes(kind));
}

export interface Scoped<T> {
  readonly id: string;
  readonly scope: StructureScope;
  readonly item: T;
}

export type Resolution<T>
  = | { readonly status: 'found'; readonly winner: Scoped<T> }
    | { readonly status: 'none' }
    | { readonly status: 'ambiguous'; readonly between: readonly [string, string] };

/** The structure that applies to a placement among the candidates (each with content on the date). */
export function resolve<T>(candidates: readonly Scoped<T>[], placement: Placement): Resolution<T> {
  const matching = candidates.filter(candidate => covers(candidate.scope, placement));
  if (matching.length === 0) return { status: 'none' };
  const winner = matching.find(candidate => matching.every(other => other.id === candidate.id || containedIn(candidate.scope, other.scope)));
  if (winner) return { status: 'found', winner };
  const [first, second] = matching;
  return { status: 'ambiguous', between: [first!.id, second!.id] };
}

/**
 * The first pair of structures that may both apply to someone and of which neither contains the
 * other: what blocks publishing, naming both.
 */
export function firstConflict(structures: readonly { readonly id: string; readonly scope: StructureScope }[]): readonly [string, string] | null {
  for (const [index, a] of structures.entries()) {
    for (const b of structures.slice(index + 1)) {
      if (overlaps(a.scope, b.scope) && !containedIn(a.scope, b.scope) && !containedIn(b.scope, a.scope)) return [a.id, b.id];
    }
  }
  return null;
}
