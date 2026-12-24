/**
 * Tables of operation group `spine` of the `people` area, in the `huvela` schema (ADR 0013),
 * prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_spine`: the Population Spine (ADR 0162): per Employment Relationship and interval
 *   (half-open, as the Timelines it is derived from), the coded coordinates the `analytics` kernel
 *   joins every Fact Source to: Establishment, Work Location, Organisational Unit, Job, Function,
 *   Position, Worker Category, contract type, arrangement, full-time equivalent, the
 *   `countsAsHeadcount` and `tracksTime` traits, and on the last interval of an ended relationship
 *   its Separation Class. Derived and never authoritative: rebuilt for a relationship in the
 *   transaction of every write to its Timelines. No names, free text or personal values; the
 *   Person, the Legal Entity, the kind and the succession kind are read from the relationship, so a
 *   Person merge is followed without a rebuild.
 * - `people_spine_allocation`: the Cost Allocation projection: the share of each Cost Centre by
 *   interval, over the same active days.
 *
 * The Establishment, Work Location, unit, Job, Position and Cost Centre are other modules' records,
 * kept as opaque ids without a foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { peopleRelationship } from '../relationships/core/schema';
import { SEPARATION_CLASSES } from './domain/spine';

const column = (name: string) => sql.identifier(name);

export const peopleSpine = tenantTable('people_spine', {
  ...classified({
    relationshipId: idColumn('relationship_id').notNull(),
    validFrom: localDateColumn('valid_from').notNull(),
    /** First day the row no longer holds; `null` while the relationship runs. */
    validTo: localDateColumn('valid_to'),
    establishmentId: idColumn('establishment_id'),
    workLocationId: idColumn('work_location_id'),
    unitId: idColumn('unit_id'),
    jobId: idColumn('job_id'),
    functionJobId: idColumn('function_job_id'),
    positionId: idColumn('position_id'),
    workerCategory: text('worker_category'),
    contractType: text('contract_type'),
    arrangement: text('arrangement'),
    /** Exact decimal, as text. */
    fullTimeEquivalent: text('full_time_equivalent'),
    countsAsHeadcount: boolean('counts_as_headcount'),
    tracksTime: boolean('tracks_time'),
    /** On the last interval of an ended relationship: how it ended. */
    separationClass: enumColumn('separation_class', SEPARATION_CLASSES),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.relationshipId, peopleRelationship),
  check('people_spine_interval_check', sql`${column('valid_to')} is null or ${column('valid_to')} > ${column('valid_from')}`),
  index('people_spine_relationship_idx').on(table.organizationId, table.relationshipId, table.validFrom),
  index('people_spine_interval_idx').on(table.organizationId, table.validFrom, table.validTo),
]);

export const peopleSpineAllocation = tenantTable('people_spine_allocation', {
  ...classified({
    relationshipId: idColumn('relationship_id').notNull(),
    validFrom: localDateColumn('valid_from').notNull(),
    validTo: localDateColumn('valid_to'),
    costCentreId: idColumn('cost_centre_id').notNull(),
    /** Exact decimal between 0 and 1, as text. */
    share: text('share').notNull(),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.relationshipId, peopleRelationship),
  check('people_spine_allocation_interval_check', sql`${column('valid_to')} is null or ${column('valid_to')} > ${column('valid_from')}`),
  index('people_spine_allocation_relationship_idx').on(table.organizationId, table.relationshipId, table.validFrom),
  index('people_spine_allocation_centre_idx').on(table.organizationId, table.costCentreId),
]);
