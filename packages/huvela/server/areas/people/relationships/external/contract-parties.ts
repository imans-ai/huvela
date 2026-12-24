/**
 * The guardrail checks of the contract terms (ADR 0014 item 4), called from inside the core
 * group's contract-terms validation so that every Movement that writes contract terms (a hire, a
 * contract change, an import) goes through them. Callers never run them by hand.
 *
 * - The External Party: required for an external worker (its agency or provider), and whenever the
 *   pack's Worker Category requires one (an intern's school, an apprentice's training entity); an
 *   organisation holding a role that fits the kind; not archived when newly named.
 * - An intern's supervisor at the school: a natural-person External Party; no other kind has one.
 * - The Contract Coordinator: required for a contractor or an external worker and refused for any
 *   other kind; a relationship of an employment kind in the same Legal Entity, confirmed and in
 *   force on the effective date, and not the relationship itself or another of the same Person.
 *   It is stored on the contract terms, never on a Reporting Line, so no manager resolution, team
 *   or population ever reads it.
 */
import { and, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { RelationshipKind } from '../core/domain/traits';
import type { FactIssue } from '../core/ports';
import { peopleRelationship } from '../core/schema';
import { coordinatorRequired, externalPartyRule, mayCoordinate, supervisorAllowed } from './domain/guardrails';
import { cleanRoles, holdsOneOf } from './domain/parties';
import { issueKey } from './errors';
import { peopleExternalParty } from './party-schema';

/** The contract-terms references this module checks, as proposed and as in force before. */
export interface ContractParties {
  readonly externalPartyId: Id | null;
  readonly supervisorPartyId: Id | null;
  readonly coordinatorRelationshipId: Id | null;
}

export interface ContractPartiesCheck {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly effectiveDate: LocalDate;
  /** The contract-terms fields the Worker Category requires. */
  readonly requiredFields: readonly string[];
  readonly proposed: ContractParties;
  readonly before: ContractParties | null;
}

async function party(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select({ type: peopleExternalParty.type, roles: peopleExternalParty.roles, archivedAt: peopleExternalParty.archivedAt })
    .from(peopleExternalParty)
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), eq(peopleExternalParty.id, id)))
    .limit(1);
  return row ?? null;
}

async function relationship(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select({
    personId: peopleRelationship.personId,
    legalEntityId: peopleRelationship.legalEntityId,
    kind: peopleRelationship.kind,
    recordState: peopleRelationship.recordState,
    startDate: peopleRelationship.startDate,
    endDate: peopleRelationship.endDate,
  }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, id)))
    .limit(1);
  return row ?? null;
}

const issue = (field: string, rule: string, params?: Readonly<Record<string, string | number>>): FactIssue => ({ field: [field], labelKey: issueKey(rule), ...(params ? { params } : {}) });

/** The issues of the External Party, supervisor and Contract Coordinator a contract-terms value names. */
export async function contractPartyIssues(ctx: OperationContext, input: ContractPartiesCheck): Promise<FactIssue[]> {
  const issues: FactIssue[] = [];
  const { proposed, before, kind } = input;

  const rule = externalPartyRule(kind, input.requiredFields.includes('externalPartyId'));
  if (proposed.externalPartyId === null) {
    if (rule.required) issues.push(issue('externalPartyId', kind === 'external_worker' ? 'external_party_required_external_worker' : 'external_party_required'));
  }
  else {
    const found = await party(ctx, proposed.externalPartyId);
    if (!found) issues.push(issue('externalPartyId', 'external_party_unknown'));
    else {
      if (found.archivedAt !== null && before?.externalPartyId !== proposed.externalPartyId) issues.push(issue('externalPartyId', 'external_party_archived'));
      if (found.type !== 'organization') issues.push(issue('externalPartyId', 'external_party_not_organization'));
      if (!holdsOneOf(cleanRoles(found.roles), rule.roles)) issues.push(issue('externalPartyId', `external_party_role_${kind}`));
    }
  }

  if (proposed.supervisorPartyId !== null) {
    if (!supervisorAllowed(kind)) issues.push(issue('supervisorPartyId', 'supervisor_not_for_kind'));
    else {
      const found = await party(ctx, proposed.supervisorPartyId);
      if (!found) issues.push(issue('supervisorPartyId', 'external_party_unknown'));
      else {
        if (found.type !== 'natural_person') issues.push(issue('supervisorPartyId', 'supervisor_not_natural_person'));
        if (found.archivedAt !== null && before?.supervisorPartyId !== proposed.supervisorPartyId) issues.push(issue('supervisorPartyId', 'external_party_archived'));
      }
    }
  }

  const coordinatorId = proposed.coordinatorRelationshipId;
  if (coordinatorId === null) {
    if (coordinatorRequired(kind)) issues.push(issue('coordinatorRelationshipId', 'coordinator_required'));
    return issues;
  }
  if (!coordinatorRequired(kind)) {
    issues.push(issue('coordinatorRelationshipId', 'coordinator_not_for_kind'));
    return issues;
  }
  const coordinator = await relationship(ctx, coordinatorId);
  if (!coordinator) {
    issues.push(issue('coordinatorRelationshipId', 'coordinator_unknown'));
    return issues;
  }
  if (coordinatorId === input.relationshipId || coordinator.personId === input.personId) issues.push(issue('coordinatorRelationshipId', 'coordinator_self'));
  if (coordinator.legalEntityId !== input.legalEntityId) issues.push(issue('coordinatorRelationshipId', 'coordinator_other_legal_entity'));
  if (!mayCoordinate(coordinator.kind)) issues.push(issue('coordinatorRelationshipId', 'coordinator_kind'));
  const inForce = coordinator.recordState === 'confirmed'
    && LocalDate.compare(coordinator.startDate, input.effectiveDate) <= 0
    && (coordinator.endDate === null || LocalDate.compare(input.effectiveDate, coordinator.endDate) <= 0);
  if (!inForce) issues.push(issue('coordinatorRelationshipId', 'coordinator_not_in_force'));
  return issues;
}
