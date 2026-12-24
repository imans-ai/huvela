/**
 * How a Person is reached by the access module (ADR 0014 item 7): a Person has no population of
 * their own; Person-level data is read through one qualifying Employment Relationship, and a Person
 * with no relationship only by an Organization-wide Grant or by the Person themself.
 *
 * The reach is a relation of `(person_id, relationship_id, legal_entity_id, unit_id, via)` rows
 * assembled from the registered sources (`registerPersonReach`): this group's row per Person with
 * no relationship columns, and the relationships group's row per relationship, both from the source
 * `people.person`; another area's rows carry its own source and may carry a unit (A2 of session
 * 17). The access predicates are written over that relation, so a Grant over one Legal Entity
 * reaches a Person through a relationship there and reveals nothing about another relationship
 * outside it, and a capability reaches a Person only through the rows of the sources it travels
 * through.
 *
 * Every Person-level read and write of the `people` area goes through `readAboutPersons`,
 * `personPopulation` and `authorizeAboutPerson`; nothing else builds an access predicate.
 */
import { type SQL, eq, sql } from 'drizzle-orm';
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import type { AnyTenantTable, DataClass } from '../../../../db/schema/columns';
import { PEOPLE_REACH_VIA, type ProjectedRow, authorize, population, readWithAccess } from '../../../../kernel/access';
import type { QueryDescriptor } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { personInOrdinaryUse } from '../lifecycle/ordinary-use';
import { type PersonReach, personReaches } from './ports';
import { peoplePerson } from './schema';

/** The reach relation's columns, for writing predicates over it. Never a table of the database. */
export const personReach = pgTable('people_person_reach', {
  personId: uuid('person_id'),
  relationshipId: uuid('relationship_id'),
  legalEntityId: uuid('legal_entity_id'),
  unitId: uuid('unit_id'),
  via: text('via'),
});

const subject = {
  person: personReach.personId,
  relationship: personReach.relationshipId,
  legalEntity: personReach.legalEntityId,
  unit: personReach.unitId,
  via: personReach.via,
};

/**
 * This group's source: every Person whose record is in ordinary use, with no relationship. Reached
 * only by an Organization-wide Grant or the self rule. A restricted record is left out.
 */
export const personWithoutRelationship: PersonReach = {
  id: 'identity-persons.person',
  via: PEOPLE_REACH_VIA,
  source: ctx => sql`select ${peoplePerson.id} as person_id, null::uuid as relationship_id, null::uuid as legal_entity_id, null::uuid as unit_id from ${peoplePerson} where ${eq(peoplePerson.organizationId, ctx.organization.id)} and ${personInOrdinaryUse(ctx, { person: peoplePerson.id })}`,
};

/** Every source's rows, each stamped with the source it was registered under (a source cannot name another). */
function reachRelation(ctx: OperationContext): SQL {
  const sources = personReaches();
  const parts = (sources.length > 0 ? sources : [personWithoutRelationship]).map(source =>
    sql`(select "reach_source"."person_id", "reach_source"."relationship_id", "reach_source"."legal_entity_id", "reach_source"."unit_id", ${source.via}::text as "via"
      from (${source.source(ctx)}) as "reach_source"("person_id", "relationship_id", "legal_entity_id", "unit_id"))`);
  return sql`(${sql.join(parts, sql` union all `)}) as "people_person_reach"`;
}

/** Rows of the reach relation for the Person in the outer query (`people_person`) that satisfy `condition`. */
const reachedWhere = (ctx: OperationContext, condition: SQL) =>
  sql`exists (select 1 from ${reachRelation(ctx)} where ${personReach.personId} = ${peoplePerson.id} and ${condition})`;

export interface PersonRead<R extends { id: Id }> {
  readonly capability: PermissionCode;
  /** The tables of the selected classified columns. */
  readonly tables: AnyTenantTable | readonly AnyTenantTable[];
  readonly fields?: Readonly<Record<string, readonly DataClass[]>>;
  /** Logs every class returned with this reason (an identifier lookup, a legal name of someone else). */
  readonly reason?: string | null;
  readonly describe?: QueryDescriptor;
  /**
   * The query, over `people_person` (not aliased): `reached` goes into its `where`, `access` into
   * its `select`. Each row's `id` is the Person's id.
   */
  query(scope: { readonly reached: SQL; readonly access: { readonly accessRules: SQL<string[]>; readonly accessPersonId: typeof peoplePerson.id } }): Promise<readonly R[]>;
}

/**
 * Reads Person-level data through the access module: the rows of Persons the viewer reaches by one
 * qualifying relationship (or an Organization-wide Grant, or the self rule), each projected by the
 * best rule that reaches it, with the access log written.
 */
export async function readAboutPersons<R extends { id: Id }>(ctx: OperationContext, request: PersonRead<R>): Promise<ProjectedRow<R>[]> {
  return readWithAccess<R>(ctx, {
    capability: request.capability,
    subjectKind: 'person',
    subject,
    tables: request.tables,
    ...(request.fields ? { fields: request.fields } : {}),
    ...(request.reason ? { reason: request.reason } : {}),
    ...(request.describe ? { describe: request.describe } : {}),
    query: ({ where, select }) => request.query({
      reached: reachedWhere(ctx, where),
      access: {
        accessRules: sql<string[]>`(select coalesce(array_agg(distinct "access_rule"), array[]::text[]) from ${reachRelation(ctx)}, unnest(${select.accessRules}) as "reach_rules"("access_rule") where ${personReach.personId} = ${peoplePerson.id})`,
        accessPersonId: peoplePerson.id,
      },
    }),
  });
}

/** The population alone, as a condition over `people_person`: for counts and existence, never fields. */
export async function personPopulation(ctx: OperationContext, capability: PermissionCode): Promise<SQL> {
  return reachedWhere(ctx, await population(ctx, { capability, subject }));
}

/** Whether the viewer reaches a Person at all under a capability. */
export async function reachesPerson(ctx: OperationContext, capability: PermissionCode, personId: Id): Promise<boolean> {
  const condition = await personPopulation(ctx, capability);
  const [row] = await ctx.tx.select({ id: peoplePerson.id }).from(peoplePerson)
    .where(sql`${eq(peoplePerson.organizationId, ctx.organization.id)} and ${eq(peoplePerson.id, personId)} and ${condition}`)
    .limit(1);
  return row !== undefined;
}

interface ReachRow {
  readonly relationship_id: Id | null;
  readonly legal_entity_id: Id | null;
  readonly unit_id: Id | null;
  readonly via: string;
}

/**
 * Before a write about a Person: the access module must allow it through one of the Person's reach
 * rows (a relationship the actor's Grant covers, or the Person with no relationship), under a
 * capability that travels through that row's source. A refusal
 * names the most telling rule: a write about oneself first.
 */
export async function authorizeAboutPerson(ctx: OperationContext, input: { capability: PermissionCode; personId: Id; classes: readonly DataClass[] }): Promise<void> {
  const result = await ctx.tx.execute(sql`select "relationship_id", "legal_entity_id", "unit_id", "via" from ${reachRelation(ctx)} where ${personReach.personId} = ${input.personId}`);
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as ReachRow[];
  const candidates: readonly ReachRow[] = rows.length > 0 ? rows : [{ relationship_id: null, legal_entity_id: null, unit_id: null, via: PEOPLE_REACH_VIA }];
  let refusal: HuvelaError | null = null;
  for (const row of candidates) {
    try {
      await authorize(ctx, {
        capability: input.capability,
        subject: { personId: input.personId, relationshipId: row.relationship_id, legalEntityId: row.legal_entity_id, unitId: row.unit_id, via: row.via },
        classes: input.classes,
      });
      return;
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || error.code === 'no_permission') throw error;
      const rule = (error.details as { rule?: string } | undefined)?.rule;
      if (refusal === null || rule === 'access.no_self_write') refusal = error;
    }
  }
  throw refusal!;
}
