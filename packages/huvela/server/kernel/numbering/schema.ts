/**
 * Tables of the `numbering` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`.
 *
 * `number_series` holds the last number given out by each series in each scope (one row per
 * series and scope, such as "protocols of Legal Entity X in 2026"). The row is locked by the
 * upsert that allocates a number, so two callers never get the same one.
 */
import { integer, text, unique } from 'drizzle-orm/pg-core';
import { tenantTable } from '../../db/schema/columns';

export const numberSeries = tenantTable('number_series', {
  /** The series' declared code (`<module>.<series>`). */
  series: text('series').notNull(),
  /** The scope values, as canonical text (`legalEntityId=…;year=2026`); `''` for one series per Organization. */
  scope: text('scope').notNull(),
  lastValue: integer('last_value').notNull(),
}, table => [unique('number_series_series_scope_unique').on(table.organizationId, table.series, table.scope)]);
