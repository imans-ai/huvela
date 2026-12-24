/**
 * Tables of the `inbox` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them. The Inbox itself is a read
 * model over its owners' records; its one table backs its own acknowledgement source.
 *
 * - `inbox_acknowledgement`: one Inbox Acknowledgement, asking one Person to see one thing an area
 *   names (its subject), under the area's key; then when the Person said they saw it, and as which
 *   Host User. Asking again for the same key, subject and Person changes nothing.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, subjectColumns, tenantTable } from '../../db/schema/columns';

export const inboxAcknowledgement = tenantTable('inbox_acknowledgement', {
  /** The asking module's key for this kind of notice, `<module folder>.<snake_case>` (`goals.assigned_goal`). */
  key: text('key').notNull(),
  /** What the Person is asked to see, with its anchors. */
  ...subjectColumns(),
  /** The Person asked. */
  recipientPersonId: classified(idColumn('recipient_person_id').notNull(), 'directory'),
  /** The text to show when the asking module's user wrote one. */
  title: text('title'),
  /** The copy key to show instead, in the asking module's locale file. */
  titleKey: text('title_key'),
  params: jsonb('params').$type<Record<string, string | number>>().notNull().default({}),
  /** Where the thing to see is shown, if anywhere. */
  link: text('link'),
  requestedAt: instantColumn('requested_at').notNull(),
  seenAt: classified(instantColumn('seen_at'), 'directory'),
  /** The Host User who said they saw it. */
  seenBy: classified(text('seen_by'), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('inbox_acknowledgement_occurrence_unique').on(table.organizationId, table.key, table.subjectKind, table.subjectId, table.recipientPersonId),
  index('inbox_acknowledgement_recipient_idx').on(table.organizationId, table.recipientPersonId, table.seenAt),
]);
