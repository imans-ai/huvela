/**
 * Example module, part 1 of 3: its table. In an area this is `server/areas/<area>/schema.ts`.
 * The example exists only for tests: it is created by `createFixtureTables`, not by a migration.
 */
import { integer, text } from 'drizzle-orm/pg-core';
import { tenantTable } from '../../../server/db/schema/columns';

export const exampleNote = tenantTable('example_note', {
  /** A human-facing number from a Number Series: text, never a key. */
  number: text('number').notNull(),
  title: text('title').notNull(),
  /** Mutable aggregates carry a version that commands compare (ADR 0013). */
  version: integer('version').notNull().default(1),
});
