/**
 * Tables of operation group `management` of the `people` area, in the `huvela` schema (ADR 0013),
 * prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_management_appointment`: a dated appointment. A Unit Head heads a unit; an Acting
 *   Manager covers a unit headship or a named manager relationship for a period. The appointed
 *   relationship and the appointing actor are both recorded; the actor is never the appointee.
 *   Ending an appointment sets its last day; one ended before its first day is cancelled. The
 *   pack's review of an acting appointment (Brazil: substitution pay) is kept with it.
 * - `people_reporting_edge`: the derived projection of who manages whom (ADR 0016 item 5): one row
 *   per report and interval with the resolved manager, how it was found and the substantive holder.
 *   Rebuilt on every write that can change `managerOf`, never authoritative: a date boundary
 *   changes nothing by itself, because every interval is already in it. A row without a manager
 *   records a relationship nobody manages (`missing` when it is not the top of the tree).
 *
 * The unit is an `org` table and is checked through `org`'s entry point, so it carries no foreign
 * key here.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { peopleRelationship } from '../relationships/core/schema';
import type { ReviewFinding } from '../relationships/core/ports';
import { APPOINTMENT_ROLES, MANAGER_SOURCES } from './domain/graph';

const column = (name: string) => sql.identifier(name);

/** The pack's review of an acting appointment, kept as it was given. */
export interface AppointmentReview {
  readonly warnings: readonly ReviewFinding[];
  readonly statutory: 'supported' | 'partial' | 'unsupported';
}

export const peopleManagementAppointment = tenantTable('people_management_appointment', {
  ...classified({
    role: enumColumn('role', APPOINTMENT_ROLES).notNull(),
    /** The unit headed or covered; `null` when an acting appointment covers a named manager. */
    unitId: idColumn('unit_id'),
    /** The manager relationship an acting appointment covers; `null` for a unit. */
    coveredRelationshipId: idColumn('covered_relationship_id'),
    /** The appointed relationship. */
    relationshipId: idColumn('relationship_id').notNull(),
    fromDate: localDateColumn('from_date').notNull(),
    /** The last day (inclusive); `null` while open-ended (a headship). */
    untilDate: localDateColumn('until_date'),
    endReason: text('end_reason'),
    cancelledAt: instantColumn('cancelled_at'),
    review: jsonb('review').$type<AppointmentReview | null>(),
  }, 'employment'),
  /** The Host User who appointed, and who ended it. */
  appointedBy: classified(text('appointed_by').notNull(), 'directory'),
  endedBy: classified(text('ended_by'), 'directory'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.relationshipId, peopleRelationship),
  reference(table.coveredRelationshipId, peopleRelationship),
  check('people_management_appointment_target_check', sql`(${column('unit_id')} is null) <> (${column('covered_relationship_id')} is null)`),
  check('people_management_appointment_head_check', sql`${column('role')} <> 'head' or ${column('unit_id')} is not null`),
  check('people_management_appointment_until_check', sql`${column('until_date')} is null or ${column('cancelled_at')} is not null or ${column('until_date')} >= ${column('from_date')}`),
  index('people_management_appointment_unit_idx').on(table.organizationId, table.unitId, table.fromDate),
  index('people_management_appointment_relationship_idx').on(table.organizationId, table.relationshipId),
  index('people_management_appointment_covered_idx').on(table.organizationId, table.coveredRelationshipId),
]);

export const peopleReportingEdge = tenantTable('people_reporting_edge', {
  ...classified({
    reportRelationshipId: idColumn('report_relationship_id').notNull(),
    /** The resolved manager; `null` when nobody manages the report in the interval. */
    managerRelationshipId: idColumn('manager_relationship_id'),
    /** The substantive holder: the covered manager for `acting` (`null` for a vacant headship), else the manager. */
    substantiveRelationshipId: idColumn('substantive_relationship_id'),
    source: enumColumn('source', MANAGER_SOURCES).notNull(),
    /** Nobody manages the report and it is not the top of the tree (HR's worklist, `people.managerMissing`). */
    missing: boolean('missing').notNull().default(false),
    validFrom: localDateColumn('valid_from').notNull(),
    /** First day the row no longer holds; `null` when it has no end. */
    validTo: localDateColumn('valid_to'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.reportRelationshipId, peopleRelationship),
  check('people_reporting_edge_interval_check', sql`${column('valid_to')} is null or ${column('valid_to')} > ${column('valid_from')}`),
  index('people_reporting_edge_manager_idx').on(table.organizationId, table.managerRelationshipId, table.validFrom),
  index('people_reporting_edge_substantive_idx').on(table.organizationId, table.substantiveRelationshipId, table.validFrom),
  index('people_reporting_edge_report_idx').on(table.organizationId, table.reportRelationshipId, table.validFrom),
]);
