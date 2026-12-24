/**
 * Tables of operation group `relationships/placement` of the `people` area, in the `huvela` schema
 * (ADR 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * Four Timelines of an Employment Relationship (ADR 0015 item 1), each row with a Movement (or,
 * an Import Run) as origin:
 *
 * - `people_work_setting`: the Establishment, the Work Location and the arrangement, and the pack's
 *   own fields (`pack_data`).
 * - `people_assignment`: the Organisational Unit and the Job (class `directory`: the Directory and
 *   the org chart show them), the optional Function (a second Job usable as one) and the optional
 *   Position (class `employment`). Exactly one per relationship on any date: the Timeline allows
 *   one believed row per day.
 * - `people_cost_allocation`: the Cost Centres and the share each takes, adding up to 1, stored
 *   explicitly (copied from the unit's default when a Movement omits it, never derived on read).
 *   Shares are exact decimal texts inside the jsonb array.
 * - `people_reporting_line`: the mode (`unit_head` or `explicit`), the named manager relationship
 *   in `explicit` mode, and the Dotted-line Managers (relationship ids, with no right attached);
 *   class `directory`, as the org chart shows who reports to whom.
 *
 * The unit, Job, Cost Centre, Establishment and Work Location belong to other modules (`org`, the
 * structure kernel): their validity is checked through those modules' entry points, so they carry
 * no foreign key here. The named manager is a relationship of this area and is referenced.
 */
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn } from '../../../../db/schema/columns';
import type { Id } from '../../../../kernel/ids';
import { WORK_ARRANGEMENTS } from '../../../../kernel/people-port';
import { timelineTable } from '../../../../kernel/timeline';
import { orgPosition } from '../../../org';
import { peopleMovement, peopleRelationship } from '../core/schema';
import { REPORTING_MODES } from './domain/placement';

const column = (name: string) => sql.identifier(name);

/** The pack fields of a work setting, keyed by pack code, with the schema version written. */
export type WorkSettingPackData = Readonly<Record<string, { readonly version: number; readonly data: Readonly<Record<string, unknown>> }>>;

/** One share of a Cost Allocation: a Cost Centre and a decimal text such as `'0.6'`. */
export interface AllocationShare {
  readonly costCentreId: Id;
  readonly share: string;
}

export const peopleWorkSetting = timelineTable('people_work_setting', {
  ...classified({
    establishmentId: idColumn('establishment_id').notNull(),
    workLocationId: idColumn('work_location_id'),
    arrangement: enumColumn('arrangement', WORK_ARRANGEMENTS).notNull(),
    packData: jsonb('pack_data').$type<WorkSettingPackData>().notNull().default({}),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.subjectId, peopleRelationship),
  reference(table.movementId, peopleMovement),
  index('people_work_setting_establishment_idx').on(table.organizationId, table.establishmentId),
]);

export const peopleAssignment = timelineTable('people_assignment', {
  ...classified({
    unitId: idColumn('unit_id').notNull(),
    jobId: idColumn('job_id').notNull(),
  }, 'directory'),
  ...classified({
    functionJobId: idColumn('function_job_id'),
    /** A Position of `org`: required while position management is on, which the Assignment then mirrors. */
    positionId: idColumn('position_id'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.subjectId, peopleRelationship),
  reference(table.movementId, peopleMovement),
  check('people_assignment_function_check', sql`${column('function_job_id')} is null or ${column('function_job_id')} <> ${column('job_id')}`),
  index('people_assignment_unit_idx').on(table.organizationId, table.unitId),
  index('people_assignment_job_idx').on(table.organizationId, table.jobId),
  reference(table.positionId, orgPosition),
  index('people_assignment_position_idx').on(table.organizationId, table.positionId),
]);

export const peopleCostAllocation = timelineTable('people_cost_allocation', {
  shares: classified(jsonb('shares').$type<readonly AllocationShare[]>().notNull(), 'employment'),
}, (table, { reference }) => [
  reference(table.subjectId, peopleRelationship),
  reference(table.movementId, peopleMovement),
]);

export const peopleReportingLine = timelineTable('people_reporting_line', {
  ...classified({
    mode: enumColumn('mode', REPORTING_MODES).notNull(),
    /** The named manager in `explicit` mode: a relationship, never a Person (ADR 0016 item 2). */
    managerRelationshipId: idColumn('manager_relationship_id'),
    /** Dotted-line Managers: shown, never given a right. */
    dottedLineIds: jsonb('dotted_line_ids').$type<readonly Id[]>().notNull().default([]),
  }, 'directory'),
}, (table, { reference }) => [
  reference(table.subjectId, peopleRelationship),
  reference(table.movementId, peopleMovement),
  foreignKey({
    name: 'people_reporting_line_manager_relationship_id_fk',
    columns: [table.organizationId, table.managerRelationshipId],
    foreignColumns: [peopleRelationship.organizationId, peopleRelationship.id],
  }),
  check('people_reporting_line_manager_check', sql`(${column('mode')} = 'explicit') = (${column('manager_relationship_id')} is not null)`),
  index('people_reporting_line_manager_idx').on(table.organizationId, table.managerRelationshipId),
]);
