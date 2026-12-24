/**
 * How relationships are reached by the access module (ADR 0014 item 7). A relationship is the
 * subject of access for everything operational: its rows are read with the relationship and its
 * Legal Entity named, so a Grant over one Legal Entity, a unit or a reporting line decides per
 * relationship, and a relationship outside the viewer's population is neither returned nor counted.
 *
 * This group also contributes one reach row per relationship to the persons group's Person reach
 * (`registerPersonReach`): a Person's personal data is then readable through one qualifying
 * relationship, without anything about another relationship outside the population.
 */
import { type SQL, eq, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import type { AnyTenantTable, DataClass } from '../../../../db/schema/columns';
import { PEOPLE_REACH_VIA, type ProjectedRow, authorize, population, readWithAccess } from '../../../../kernel/access';
import type { QueryDescriptor } from '../../../../kernel/audit';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { relationshipInOrdinaryUse } from '../../identity/lifecycle/ordinary-use';
import type { PersonReach } from '../../identity/persons/ports';
import { relationshipKind } from './kinds';
import type { RelationshipRow } from './rows';
import { peopleRelationship } from './schema';

const subject = { person: peopleRelationship.personId, relationship: peopleRelationship.id, legalEntity: peopleRelationship.legalEntityId };

/**
 * One reach row per relationship, whatever its state, while the record with its Legal Entity is in
 * ordinary use: an ended or cancelled one still reaches its Person until the record is restricted
 * (`identity/lifecycle`).
 */
export const relationshipReach: PersonReach = {
  id: 'relationships-core.relationship',
  via: PEOPLE_REACH_VIA,
  source: ctx => sql`select ${peopleRelationship.personId} as person_id, ${peopleRelationship.id} as relationship_id, ${peopleRelationship.legalEntityId} as legal_entity_id, null::uuid as unit_id from ${peopleRelationship} where ${eq(peopleRelationship.organizationId, ctx.organization.id)} and ${relationshipInOrdinaryUse(ctx, { person: peopleRelationship.personId, legalEntity: peopleRelationship.legalEntityId })}`,
};

export interface RelationshipRead<R extends { id: Id }> {
  readonly capability: PermissionCode;
  readonly tables: AnyTenantTable | readonly AnyTenantTable[];
  readonly fields?: Readonly<Record<string, readonly DataClass[]>>;
  readonly describe?: QueryDescriptor;
  /** The query over `people_relationship` (not aliased): `where` into its condition, `select` into its selection; each row's `id` is the relationship's. */
  query(scope: { readonly where: SQL; readonly select: { readonly accessRules: SQL<string[]>; readonly accessPersonId: typeof peopleRelationship.personId } }): Promise<readonly R[]>;
}

/** Reads relationship rows through the access module, each projected by the rule that reaches it. */
export async function readAboutRelationships<R extends { id: Id }>(ctx: OperationContext, request: RelationshipRead<R>): Promise<ProjectedRow<R>[]> {
  return readWithAccess<R>(ctx, {
    capability: request.capability,
    subjectKind: relationshipKind,
    subject,
    tables: request.tables,
    ...(request.fields ? { fields: request.fields } : {}),
    ...(request.describe ? { describe: request.describe } : {}),
    query: ({ where, select }) => request.query({ where, select: { accessRules: select.accessRules, accessPersonId: peopleRelationship.personId } }),
  });
}

/** The viewer's population over `people_relationship`, for counts, existence and list predicates. */
export async function relationshipPopulation(ctx: OperationContext, capability: PermissionCode): Promise<SQL> {
  return population(ctx, { capability, subject });
}

/** Before a write about one relationship: refused about oneself, outside the population or without the classes. */
export async function authorizeAboutRelationship(ctx: OperationContext, input: { capability: PermissionCode; relationship: Pick<RelationshipRow, 'id' | 'personId' | 'legalEntityId'>; classes: readonly DataClass[] }): Promise<void> {
  await authorize(ctx, {
    capability: input.capability,
    subject: { personId: input.relationship.personId, relationshipId: input.relationship.id, legalEntityId: input.relationship.legalEntityId },
    classes: input.classes,
  });
}
