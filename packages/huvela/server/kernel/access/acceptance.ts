/**
 * The adapter the `access` kernel module asks and another module serves: whether a Person accepted
 * the version in force of a Policy Document. The documents kernel, listed after this module, holds
 * Acceptances; the composition root registers the adapter with `registerGrantAcceptance`, so this
 * module never imports it.
 *
 * A Grant whose constraints ask an Acceptance gives nothing until the port says the holder's Person
 * gave it. Without an adapter, or for a holder linked to no Person, the answer is no.
 */
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import { type GrantFacts, grantInForce } from './domain/rules';

export interface GrantAcceptancePort {
  /** Whether the Person accepted the version in force of the Policy Document `policyId`. */
  accepted(ctx: OperationContext, input: { readonly policyId: Id; readonly personId: Id }): Promise<boolean>;
}

let served: GrantAcceptancePort | null = null;

/** Registers the adapter, from a composition file. Returns what puts the previous one back, for tests. */
export function registerGrantAcceptance(port: GrantAcceptancePort): () => void {
  const previous = served;
  served = port;
  return () => {
    if (served === port) served = previous;
  };
}

/** Whether the Person accepted the policy; no when nobody serves the port or there is no Person. */
export async function acceptedPolicy(ctx: OperationContext, input: { readonly policyId: Id; readonly personId: Id | null }): Promise<boolean> {
  if (served === null || input.personId === null) return false;
  return served.accepted(ctx, { policyId: input.policyId, personId: input.personId });
}

/** The Grants in force at `now` that need an Acceptance and whose holder's Person gave it. */
export async function acceptedGrantIds(ctx: OperationContext, input: { readonly grants: readonly GrantFacts[]; readonly personId: Id | null; readonly now: Instant }): Promise<Id[]> {
  const accepted: Id[] = [];
  for (const grant of input.grants) {
    const policyId = grant.constraints?.requiresAcceptance?.policy;
    if (!policyId || !grantInForce(grant, input.now)) continue;
    if (await acceptedPolicy(ctx, { policyId, personId: input.personId })) accepted.push(grant.id);
  }
  return accepted;
}
