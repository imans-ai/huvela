/**
 * Tables of the `calendar` kernel module, in the `huvela` schema (ADR 0013). Re-exported by
 * `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * - `calendar_day`: a day the Organization adds to a calendar, on a whole Legal Entity or on one
 *   Establishment: a public holiday the Country Pack does not ship (a Brazilian municipality's, or
 *   any holiday in a country on the `generic` pack) or a day the employer observes. National and
 *   subdivision holidays come from pack datasets and are never rows.
 *
 * A removed day keeps its row (`removed_at`), so what a calendar said on a past date can be
 * explained. The Legal Entity and Establishment ids carry no foreign key: their tables belong to
 * the structure module, whose entry point the commands ask before they write.
 */
import { index, integer, text } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import { ORGANIZATION_DAY_KINDS } from './domain/year';

export { ORGANIZATION_DAY_KINDS } from './domain/year';
export type { OrganizationDayKind } from './domain/year';

export const calendarDay = tenantTable('calendar_day', {
  /** Always set: the Legal Entity of the calendar, also when the day is on one of its Establishments. */
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** Null for a day on the whole Legal Entity. */
  establishmentId: idColumn('establishment_id'),
  date: localDateColumn('date').notNull(),
  kind: enumColumn('kind', ORGANIZATION_DAY_KINDS).notNull(),
  label: text('label').notNull(),
  /** The law or decision that makes it a holiday, as its author cites it. */
  source: text('source'),
  removedAt: instantColumn('removed_at'),
  removedBy: text('removed_by'),
  version: integer('version').notNull().default(1),
}, table => [
  index('calendar_day_scope_idx').on(table.organizationId, table.legalEntityId, table.date),
]);
