/**
 * Tables of operation group `movements/batches` of the `people` area, in the `huvela` schema (ADR
 * 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_movement_batch`: one Movement Batch (ADR 0015 item 5): its Movement type, effective
 *   date and reason, its state, where its rows came from (a filter with common values, a changes
 *   sheet of an Import Run, or a Reorganization), the membership frozen when it was drafted (the
 *   relationship ids, in order), the Approval Case deciding it, the rows whose basis went stale,
 *   and the batches it was split into when no route covered it whole. Its Movements point at it
 *   through `people_movement.batch_id`, which the relationship core's migration already holds.
 *
 * The Import Run and the Approval Case are other modules' tables: their ids are kept without a
 * foreign key, as the relationship core does.
 */
import { index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { Id } from '../../../../kernel/ids';
import { MOVEMENT_TYPES } from '../../relationships/core/domain/movement-types';
import { BATCH_SOURCES, BATCH_STATES } from './domain/batches';

/** The filter a batch was built from, as the people list sends it, kept to show how the members were found. */
export interface BatchFilter {
  readonly worklist?: string | null;
  readonly filters?: Readonly<Record<string, string>> | null;
  readonly personIds?: readonly Id[] | null;
  readonly relationshipIds?: readonly Id[] | null;
}

export const peopleMovementBatch = tenantTable('people_movement_batch', {
  ...classified({
    type: enumColumn('type', MOVEMENT_TYPES).notNull(),
    /** A code of the `people.movement_reason` Catalog. */
    reasonCode: text('reason_code'),
    effectiveDate: localDateColumn('effective_date').notNull(),
    state: enumColumn('state', BATCH_STATES).notNull(),
    source: enumColumn('source', BATCH_SOURCES).notNull(),
    /** How the members were found, for a batch built from a filter. */
    filter: jsonb('filter').$type<BatchFilter | null>(),
    /** The values set for every member, by fact-group code, before they were laid over each member's values. */
    common: jsonb('common').$type<Readonly<Record<string, unknown>>>().notNull().default({}),
    /** The relationships of the batch, frozen when it was drafted; changed only by adding or removing rows. */
    members: jsonb('members').$type<readonly Id[]>().notNull().default([]),
    /** The Legal Entities of the members, for the approval scope and the list. */
    legalEntityIds: jsonb('legal_entity_ids').$type<readonly Id[]>().notNull().default([]),
    /** Members whose basis changed before the batch was applied. */
    staleMembers: jsonb('stale_members').$type<readonly Id[]>().notNull().default([]),
    approvalCaseId: idColumn('approval_case_id'),
    /** The Import Run whose changes sheet built it. */
    importRunId: idColumn('import_run_id'),
    /** The Reorganization it belongs to. */
    reorganizationId: idColumn('reorganization_id'),
    /** The batch it was split from. */
    splitFromId: idColumn('split_from_id'),
    appliedAt: instantColumn('applied_at'),
  }, 'employment'),
  /** The Host User who drafted it. */
  requestedBy: classified(text('requested_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  index('people_movement_batch_state_idx').on(table.organizationId, table.state, table.effectiveDate),
  index('people_movement_batch_run_idx').on(table.organizationId, table.importRunId),
]);
