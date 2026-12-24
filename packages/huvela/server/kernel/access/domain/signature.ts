/**
 * What an Access Signature is a hash of, as a pure function: everything that decides what an actor
 * may see, and nothing else.
 *
 * - The Host Permissions the session holds among the codes this module knows (every capability and
 *   entitlement of the actor's Grants, every registered capability, every class Permission).
 * - Each Grant in force (and accepted where it needs it) by its content: kind, capabilities, Data
 *   Classes, Aggregate Entitlements, population and whether it leaves the holder's line out. Not
 *   its id, its dates or its reason: two users with the same access share a signature, and a Grant
 *   replaced by an identical one changes nothing. What break-glass never carries is left out.
 * - The derived rules' results today: the linked Person and their relationships (the self rule),
 *   and the relationships reporting to them at every level (the reporting line); and the actor's
 *   stage, which closes capabilities whatever the rules say.
 *
 * The day itself is not part of it: the signature changes when a Grant or a rule's result changes,
 * not when time passes.
 */
import type { Id } from '../../ids';
import type { Instant } from '../../time';
import type { ActorStage } from './stage';
import { BREAK_GLASS_EXCLUDED, type GrantFacts, grantCarries, grantInForce, needsAcceptance } from './rules';

export interface SignatureInput {
  /** The actor's Actor Stage (null: not linked), which closes capabilities whatever the Grants say. */
  readonly stage: ActorStage | null;
  readonly personId: Id | null;
  readonly relationshipIds: readonly Id[];
  /** The relationships reporting to the actor's today, at every level. */
  readonly reportingLine: readonly Id[];
  /** The Host Permissions held, among the codes this module knows. */
  readonly permissions: readonly string[];
  readonly grants: readonly GrantFacts[];
  readonly acceptedGrantIds: readonly Id[];
  readonly now: Instant;
}

const sorted = <T extends string>(items: readonly T[]): T[] => [...new Set(items)].sort();

/** What a Grant gives, without what names or dates it. */
function grantContent(grant: GrantFacts) {
  const breakGlass = grant.kind === 'break_glass';
  return {
    kind: grant.kind,
    capabilities: sorted(grant.capabilities.filter(code => grantCarries(grant, code))),
    dataClasses: sorted(breakGlass ? grant.dataClasses.filter(item => !BREAK_GLASS_EXCLUDED.includes(item)) : grant.dataClasses),
    aggregateEntitlements: breakGlass ? [] : sorted(grant.aggregateEntitlements ?? []),
    legalEntityIds: grant.legalEntityIds === null ? null : sorted(grant.legalEntityIds),
    unitIds: grant.unitIds === null ? null : sorted(grant.unitIds),
    excludeOwnLine: grant.constraints?.excludeOwnLine === true,
    // An area Grant's population kind and record; absent on every other Grant, whose content is
    // unchanged.
    ...(grant.populationKind ? { populationKind: { code: grant.populationKind.code, ref: Object.fromEntries(Object.entries(grant.populationKind.ref).sort()) } } : {}),
    ...(grant.resource ? { resource: grant.resource } : {}),
  };
}

/** The content an Access Signature hashes, in a canonical form (sorted keys, sorted lists). */
export function signatureContent(input: SignatureInput): string {
  const grants = input.grants
    .filter(grant => grantInForce(grant, input.now))
    .filter(grant => !needsAcceptance(grant) || input.acceptedGrantIds.includes(grant.id))
    .map(grant => JSON.stringify(grantContent(grant)));
  return JSON.stringify({
    grants: sorted(grants),
    permissions: sorted(input.permissions),
    person: input.personId,
    relationships: sorted(input.relationshipIds),
    reportingLine: sorted(input.reportingLine),
    stage: input.stage,
  });
}
