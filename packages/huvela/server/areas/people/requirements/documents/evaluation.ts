/**
 * `documentRequirements`: which documents each relationship needs on a date, evaluated at read time
 * from the merged requirement set, the type policies, the Person's Documents and the requests
 * already open. The one evaluation completeness, the Documents tab, the review of uploads and the
 * confirmation all read, so command validation and the screens never disagree.
 *
 * - `evaluateRequirements(ctx, { relationshipIds, date })`: batched, no access projection (the
 *   callers decide access for their own subject); every state carries the type's Data Class so a
 *   screen hides what the viewer may not see.
 * - `documentRequirements(ctx, { relationshipId, date })`: the stable read of one relationship.
 * - `requirementsOf(ctx, { personId, on? })`: the Documents tab and "My record": the relationships
 *   of a Person the viewer reaches, each with the states of the types the viewer's rule allows.
 */
import { and, eq } from 'drizzle-orm';
import type { DataClass } from '../../../../db/schema/columns';
import { linkedPersonOf } from '../../../../kernel/access';
import { type DocumentView, documentFacts, requestFacts } from '../../../../kernel/documents';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { peopleRelationship } from '../../relationships/core/schema';
import { reachedRelationships } from './access';
import {
  type DocumentFact, type EffectiveRequirement, type PredicateKind, type RequirementState, type Severity, type Trigger, appliesTo, requirementState,
} from './domain/rules';
import { notFound } from './errors';
import { type RelationshipFacts, relationshipFacts } from './facts';
import { SELF, VIEW, requirementsToday } from './kinds';
import { FALLBACK_POLICY, type PolicyView, policiesFor } from './policies';
import { effectiveRequirements } from './requirements';
import type { ServingRequirements } from './serving';

/** The request open for a requirement, as the person and HR see it. */
export interface OpenRequest {
  readonly id: Id;
  readonly state: 'open' | 'submitted';
  readonly dueOn: LocalDate;
  readonly overdue: boolean;
  readonly taskId: Id | null;
  readonly version: number;
}

/** One requirement of a relationship with its state on the date. */
export interface RequirementStatus {
  readonly key: string;
  readonly type: string;
  /** The copy key of the type's name. */
  readonly labelKey: string;
  readonly dataClass: DataClass;
  readonly source: EffectiveRequirement['source'];
  readonly pack: string | null;
  readonly severity: Severity;
  readonly trigger: Trigger;
  readonly dueDays: number;
  readonly state: RequirementState;
  /** The Document that decides the state (the one in force, or the draft waiting for review). */
  readonly documentId: Id | null;
  /** The day the Document in force must be renewed. */
  readonly renewOn: LocalDate | null;
  readonly heldOutside: { readonly reason: string } | null;
  /** Predicates whose fact is not known yet; the requirement is applied while they are. */
  readonly unknownFacts: readonly PredicateKind[];
  readonly request: OpenRequest | null;
}

export interface RelationshipRequirements {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly statuses: readonly RequirementStatus[];
}

/** The evaluation of one relationship, with what it was read from. */
export interface Evaluated extends RelationshipRequirements {
  readonly facts: RelationshipFacts;
  readonly serving: ServingRequirements;
  readonly requirements: readonly EffectiveRequirement[];
  readonly policies: ReadonlyMap<string, PolicyView>;
}

/** A Document as the rules read it. */
export const documentFactOf = (view: DocumentView): DocumentFact => ({
  id: view.id,
  type: view.type,
  relationshipId: view.relationshipId,
  issued: view.current !== null,
  issuedOn: view.current?.issuedAt ? LocalDate.parse(view.current.issuedAt.slice(0, 10)) : null,
  pendingReview: view.draft !== null,
  expiresOn: view.expiresOn,
});

/** The copy key of a type's name: the policy's, else the documents kernel's. */
export const typeLabelKey = (type: string, policy: PolicyView | undefined): string => policy?.labelKey ?? `huvela.documents.types.${type}`;

/** The policy of a type for a country's pack, or the fallback. */
export const policyFrom = (policies: ReadonlyMap<string, PolicyView>, type: string): PolicyView =>
  policies.get(type) ?? { ...FALLBACK_POLICY, type, labelKey: null, source: 'fallback', restriction: null, id: null, version: 0 };

/** The requirements of many relationships on a date, each with its state; unknown ids are left out. */
export async function evaluateRequirements(ctx: OperationContext, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<Map<Id, Evaluated>> {
  const date = LocalDate.parse(input.date);
  const today = requirementsToday(ctx);
  const facts = await relationshipFacts(ctx, { relationshipIds: input.relationshipIds, date });
  const out = new Map<Id, Evaluated>();
  if (facts.size === 0) return out;
  const personIds = [...new Set([...facts.values()].map(item => item.personId))];
  const documents = (await documentFacts(ctx, { personIds })).map(view => ({ personId: view.personId, fact: documentFactOf(view) }));
  const requests = (await requestFacts(ctx, { personIds })).filter(request => request.state === 'open' || request.state === 'submitted');
  const byCountry = new Map<string, { serving: ServingRequirements; requirements: EffectiveRequirement[]; policies: Map<string, PolicyView> }>();
  for (const item of facts.values()) {
    if (byCountry.has(item.entityCountry)) continue;
    const { serving, requirements } = await effectiveRequirements(ctx, item.entityCountry, date);
    byCountry.set(item.entityCountry, { serving, requirements, policies: await policiesFor(ctx, item.entityCountry, date) });
  }
  for (const item of facts.values()) {
    const { serving, requirements, policies } = byCountry.get(item.entityCountry)!;
    const own = documents.filter(document => document.personId === item.personId).map(document => document.fact);
    const statuses: RequirementStatus[] = [];
    for (const requirement of requirements) {
      const verdict = appliesTo(requirement.predicates, item);
      if (!verdict.applies) continue;
      const policy = policyFrom(policies, requirement.type);
      const reading = requirementState(requirement, policy, own, { relationshipId: item.relationshipId, today: LocalDate.compare(today, date) > 0 ? today : date });
      const request = requests.find(candidate => candidate.personId === item.personId && candidate.type === requirement.type
        && (policy.subject !== 'relationship' || candidate.relationshipId === item.relationshipId));
      statuses.push({
        key: requirement.key,
        type: requirement.type,
        labelKey: typeLabelKey(requirement.type, policy),
        dataClass: policy.dataClass,
        source: requirement.source,
        pack: requirement.pack,
        severity: requirement.severity,
        trigger: requirement.trigger,
        dueDays: requirement.dueDays,
        state: reading.state,
        documentId: reading.documentId,
        renewOn: reading.renewOn,
        heldOutside: requirement.heldOutside,
        unknownFacts: verdict.unknown,
        request: request ? { id: request.id, state: request.state === 'open' ? 'open' : 'submitted', dueOn: request.dueOn, overdue: request.overdue, taskId: request.taskId, version: request.version } : null,
      });
    }
    out.set(item.relationshipId, {
      relationshipId: item.relationshipId,
      personId: item.personId,
      legalEntityId: item.legalEntityId,
      pack: serving.pack,
      recordsOnly: serving.recordsOnly,
      statuses,
      facts: item,
      serving,
      requirements,
      policies,
    });
  }
  return out;
}

const plain = (evaluated: Evaluated): RelationshipRequirements => ({
  relationshipId: evaluated.relationshipId,
  personId: evaluated.personId,
  legalEntityId: evaluated.legalEntityId,
  pack: evaluated.pack,
  recordsOnly: evaluated.recordsOnly,
  statuses: evaluated.statuses,
});

/**
 * The documents a relationship needs on a date, each with its state (satisfied, held outside,
 * missing, invalid, unverified, expiring) and the request open for it. A stable read for other
 * areas: no access projection, the caller decides access for the relationship.
 */
export const documentRequirements = defineQuery('people.documentRequirements', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<RelationshipRequirements> => {
  const found = (await evaluateRequirements(ctx, { relationshipIds: [input.relationshipId], date: input.date })).get(input.relationshipId);
  if (!found) throw notFound('employment_relationship');
  return plain(found);
});

export interface PersonRequirementsView {
  /** `null` when the viewer asked for their own and is linked to no Person. */
  readonly personId: Id | null;
  readonly on: LocalDate;
  /** Whether the viewer is the Person (their own requirements, under the self rule). */
  readonly self: boolean;
  readonly relationships: readonly RelationshipRequirements[];
}

/**
 * The requirements of a Person's relationships the viewer reaches (their own under the self rule,
 * when no Person is named; others' under `huvela.people.view`), each state shown only when the viewer's rule allows the
 * type's Data Class. Drafts and cancelled relationships are left out.
 */
export const requirementsOf = defineQuery('people.requirementsOf', async (ctx, input: { personId?: Id | null; on?: LocalDate | null }): Promise<PersonRequirementsView> => {
  const on = input.on ? LocalDate.parse(input.on) : requirementsToday(ctx);
  const linked = await linkedPersonOf(ctx);
  const personId = input.personId ?? linked;
  if (personId === null) return { personId: null, on, self: true, relationships: [] };
  const self = linked === personId;
  const ids = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId), eq(peopleRelationship.recordState, 'confirmed')));
  const evaluated = await evaluateRequirements(ctx, { relationshipIds: ids.map(row => row.id), date: on });
  const classes = [...new Set([...evaluated.values()].flatMap(item => item.statuses.map(status => status.dataClass)))];
  const reached = await reachedRelationships(ctx, {
    capability: self && !ctx.can(VIEW) ? SELF : VIEW,
    personId,
    relationshipIds: [...evaluated.keys()],
    classes,
    ...(self && !ctx.can(VIEW) ? { selfOnly: true } : {}),
  });
  const relationships = reached.flatMap((relationship) => {
    const found = evaluated.get(relationship.id);
    if (!found) return [];
    return [{ ...plain(found), statuses: found.statuses.filter(status => relationship.classes.has(status.dataClass)) }];
  });
  return { personId, on, self, relationships };
});
