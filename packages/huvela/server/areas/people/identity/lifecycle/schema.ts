/**
 * Tables of operation group `identity/lifecycle` of the `people` area, in the `huvela` schema (ADR
 * 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_merge`: one row per merge of two Persons: the survivor, the absorbed Person, the reason
 *   and who merged them, and which modules re-pointed references. Immutable (`make_immutable`): a
 *   merge has no inverse. A Person is absorbed once.
 */
import { index, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, tenantTable } from '../../../../db/schema/columns';
import { peoplePerson } from '../persons/schema';

export const peopleMerge = tenantTable('people_merge', {
  survivorId: idColumn('survivor_id').notNull(),
  absorbedId: idColumn('absorbed_id').notNull(),
  /** Why HR merged them, as they wrote it: it may describe the people. */
  reason: classified(text('reason').notNull(), 'personal_identity'),
  /** The Host User (or the user a machine acts for) who merged them. */
  actor: classified(text('actor').notNull(), 'directory'),
  /** The modules whose references were re-pointed, in the order they ran. */
  repointed: jsonb('repointed').$type<readonly string[]>().notNull(),
}, (table, { reference }) => [
  reference(table.survivorId, peoplePerson),
  reference(table.absorbedId, peoplePerson),
  unique('people_merge_absorbed_unique').on(table.organizationId, table.absorbedId),
  index('people_merge_survivor_idx').on(table.organizationId, table.survivorId),
]);
