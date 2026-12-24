/**
 * Tables of operation group `feed` of the `intranet` area, in the `huvela` schema (ADR 0013),
 * prefixed `intranet_`. Re-exported by the area's `schema.ts`.
 */
import { integer, text, unique, index } from 'drizzle-orm/pg-core';
import { idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';

export const intranetFeedEntry = tenantTable('intranet_feed_entry', {
  kind: text('kind').notNull(),
  reference: idColumn('reference').notNull(),
  sourceRevision: integer('source_revision').notNull(),
  publishedAt: instantColumn('published_at').notNull(),
  expiresAt: instantColumn('expires_at'),
  audienceVersionId: idColumn('audience_version_id'),
  withdrawnAt: instantColumn('withdrawn_at'),
}, t => [
  unique('intranet_feed_entry_source_unique').on(t.organizationId, t.kind, t.reference),
  index('intranet_feed_entry_order_idx').on(t.organizationId, t.publishedAt, t.id),
]);
