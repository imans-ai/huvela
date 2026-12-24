/**
 * How the group's Person-level rows (Observations, Reference Person labels) are read through the
 * access module: a Person has no population of their own, so each row is joined to the Person's
 * relationships (every one the people port knows, ended ones included, and one row without a
 * relationship for the self rule and an Organization-wide Grant). A row is returned when one of
 * them is in the viewer's population, with the fields of the classes that rule carries, and the
 * access log names it; nothing about a relationship outside the population is revealed.
 */
import { type SQL, sql } from 'drizzle-orm';
import { type AnyPgColumn, pgTable, uuid } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import type { AnyTenantTable } from '../../../db/schema/columns';
import { type ProjectedRow, readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id, SubjectKind } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';

/** The relation's columns, for predicates over it. Never a table of the database. */
const reach = pgTable('competencies_person_reach', {
  personId: uuid('person_id'),
  relationshipId: uuid('relationship_id'),
  legalEntityId: uuid('legal_entity_id'),
});

async function reachRows(ctx: OperationContext, personIds: readonly Id[]): Promise<SQL> {
  const rows: SQL[] = [];
  for (const personId of new Set(personIds)) {
    rows.push(sql`(${personId}::uuid, null::uuid, null::uuid)`);
    for (const relationship of await people(ctx).relationshipHistory(ctx, { personId })) {
      rows.push(sql`(${personId}::uuid, ${relationship.relationshipId}::uuid, ${relationship.legalEntityId}::uuid)`);
    }
  }
  return sql`(values ${sql.join(rows, sql`, `)}) as "competencies_person_reach"("person_id", "relationship_id", "legal_entity_id")`;
}

export interface PersonRowsRead<R extends { id: Id }> {
  readonly capability: PermissionCode;
  readonly subjectKind: SubjectKind;
  readonly personIds: readonly Id[];
  readonly tables: AnyTenantTable;
  /** The rows' Person column. */
  readonly personColumn: AnyPgColumn;
  /**
   * The area's query over its table: `reached` goes into its `where`, `access` into its `select`.
   */
  query(scope: { readonly reached: SQL; readonly access: { readonly accessRules: SQL<string[]>; readonly accessPersonId: AnyPgColumn } }): Promise<readonly R[]>;
}

/** Reads rows about Persons through the access module, as the module's comment says. */
export async function readAboutPersons<R extends { id: Id }>(ctx: OperationContext, read: PersonRowsRead<R>): Promise<ProjectedRow<R>[]> {
  if (read.personIds.length === 0) return [];
  const relation = await reachRows(ctx, read.personIds);
  return readWithAccess<R>(ctx, {
    capability: read.capability,
    subjectKind: read.subjectKind,
    subject: { person: reach.personId, relationship: reach.relationshipId, legalEntity: reach.legalEntityId },
    tables: read.tables,
    query: ({ where, select }) => read.query({
      reached: sql`exists (select 1 from ${relation} where ${reach.personId} = ${read.personColumn} and ${where})`,
      access: {
        accessRules: sql<string[]>`(select coalesce(array_agg(distinct "access_rule"), array[]::text[]) from ${relation}, unnest(${select.accessRules}) as "reach_rules"("access_rule") where ${reach.personId} = ${read.personColumn})`,
        accessPersonId: read.personColumn,
      },
    }),
  });
}
