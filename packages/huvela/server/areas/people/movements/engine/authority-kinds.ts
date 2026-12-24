/**
 * The registry of Movement Authority kinds (ADR 0175). A kind is registered once, from the
 * composition root, by the module whose record decides Movements: `people.movement_case` (a
 * Movement's own Approval Case, ADR 0082) here, `compensation.decision_package` (ADR 0062) and
 * `career.promotion_nomination` (ADR 0125) in their areas.
 *
 * A kind supplies a verifier. Given its reference to a record, it answers `null` when no such
 * record exists in the Organization, or what the record decided: whether it is resolved at an
 * immutable revision, that revision, the relationship it is about, the Movement types it may
 * authorise and the hash of the payload it approved (`authorityPayloadHash`). The engine checks the
 * rest: the same relationship, a listed type, resolved, never used before, exactly this payload.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { AuthorityFinding } from './domain/authority';

export interface AuthorityKind {
  /** `<module folder>.<snake_case>`: `people.movement_case`. */
  readonly kind: string;
  /** Reads the record the reference names, in the caller's transaction; never writes. */
  verify(ctx: OperationContext, input: { readonly ref: string }): Promise<AuthorityFinding | null>;
  /**
   * How many days an unused authority may wait for its release, counted from the day it is
   * authorised, unless the caller names the last day. Default 30 (ADR 0082: "an authorization not
   * used within a configured period returns to HR").
   */
  readonly validForDays?: number;
}

const KIND = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const kinds = new Map<string, AuthorityKind>();

/** The default number of days an unused authority may wait. */
export const DEFAULT_VALID_FOR_DAYS = 30;

/**
 * Registers an authority kind (composition only). The same definition registered again changes
 * nothing; another definition under a registered kind is refused. Returns the removal, for tests.
 */
export function registerAuthorityKind(definition: AuthorityKind): () => void {
  if (!KIND.test(definition.kind)) throw new TypeError(`An authority kind is named <module>.<snake_case>, not "${definition.kind}"`);
  const days = definition.validForDays;
  if (days !== undefined && (!Number.isInteger(days) || days < 1)) throw new TypeError(`Authority kind ${definition.kind}: validForDays is a whole number of days from 1`);
  const existing = kinds.get(definition.kind);
  if (existing && existing !== definition) throw new TypeError(`Authority kind ${definition.kind} is registered already`);
  kinds.set(definition.kind, definition);
  return () => {
    if (kinds.get(definition.kind) === definition) kinds.delete(definition.kind);
  };
}

/** The registered kind, or `undefined`. */
export const authorityKind = (kind: string): AuthorityKind | undefined => kinds.get(kind);
