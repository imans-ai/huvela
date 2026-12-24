/**
 * Tables of the `audience` kernel module, in the `huvela` schema (ADR 0013), prefixed `audience_`.
 * Re-exported by `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `audience_definition`: one Audience, owned by the module that made it (`audience` for a Named Audience an
 *   author saved, or the consumer's folder for one it keeps for itself). A Named Audience has a
 *   name, unique among the Organization's Named Audiences that are not archived. `latest` is the
 *   number of its newest version; `version` is raised by every change, for `If-Match`.
 * - `audience_version`: one immutable definition version, numbered from 1 per Audience: its groups
 *   of Relationship Predicates and its exclusion groups, with the hash of the whole definition
 *   (Persons included) as it was defined. A consumer stores this row's id; an edit adds a version
 *   and never changes one.
 * - `audience_version_person`: the Persons a version lists by name, as `listed` or `excluded`. They
 *   belong to the version but sit apart from it, so that a merge of two Persons can re-point them
 *   and disposal can erase them, which an immutable row would refuse.
 */
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, tenantTable } from '../../db/schema/columns';
import type { AudienceGroup } from './domain/definition';

/** How a version names a Person. */
export const PERSON_ROLES = ['listed', 'excluded'] as const;
export type PersonRole = (typeof PERSON_ROLES)[number];

/** What a version stores of its groups; Persons are rows of `audience_version_person`. */
export interface StoredDefinition {
  readonly groups: readonly AudienceGroup[];
  readonly exclusionGroups: readonly AudienceGroup[];
}

/** A bare column name, for a partial index's condition. */
const column = (name: string) => sql`${sql.identifier(name)}`;

export const audienceDefinition = tenantTable('audience_definition', {
  /** The Named Audience's name; `null` for an Audience a consumer keeps for itself. */
  name: text('name'),
  /** The folder of the module that made it (`audience`, `intranet`). */
  ownerModule: text('owner_module').notNull(),
  /** The number of the newest version. */
  latest: integer('latest').notNull().default(1),
  archivedAt: instantColumn('archived_at'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('audience_definition_name_unique').on(table.organizationId, table.name).where(sql`${column('name')} is not null and ${column('archived_at')} is null`),
]);

export const audienceVersion = tenantTable('audience_version', {
  audienceId: idColumn('audience_id').notNull(),
  number: integer('number').notNull(),
  definition: jsonb('definition').$type<StoredDefinition>().notNull(),
  /** SHA-256 of the canonical definition, Persons included. */
  hash: text('hash').notNull(),
}, (table, { reference }) => [
  reference(table.audienceId, audienceDefinition),
  unique('audience_version_number_unique').on(table.organizationId, table.audienceId, table.number),
]);

export const audienceVersionPerson = tenantTable('audience_version_person', {
  versionId: idColumn('version_id').notNull(),
  personId: classified(idColumn('person_id').notNull(), 'directory'),
  role: enumColumn('role', PERSON_ROLES).notNull(),
}, (table, { reference }) => [
  reference(table.versionId, audienceVersion),
  unique('audience_version_person_unique').on(table.organizationId, table.versionId, table.personId, table.role),
  index('audience_version_person_person_idx').on(table.organizationId, table.personId),
]);
