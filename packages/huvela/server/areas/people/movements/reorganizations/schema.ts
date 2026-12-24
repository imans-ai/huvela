/**
 * Tables of operation group `movements/reorganizations` of the `people` area, in the `huvela` schema
 * (ADR 0013), prefixed `people_`. Re-exported by the area's `schema.ts`.
 *
 * - `people_reorganization`: a Reorganization plan: its name, effective date and state; the unit
 *   operations (create, rename, move, close; a created unit's id is chosen when drafted, so people
 *   can be moved into it); the people it moves, each with the values that change (unit, reporting
 *   mode, Cost Allocation); the heads it appoints; the existing units it touches (for the
 *   one-submitted-plan-per-unit rule); and, once applied, the Movement Batch it wrote, the units it
 *   created and the appointments it made, so that it can be cancelled before its date.
 *
 * The batch is this area's table; the Approval Case, the units and the appointments are other
 * modules' or groups' records, kept by id without a foreign key.
 */
import { index, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { Id } from '../../../../kernel/ids';
import type { PlanOperation, PlannedAppointment } from './domain/plan';
import { REORGANIZATION_STATES } from './domain/states';

/** A person the plan moves, with only the values that change, by fact-group code. */
export interface PlanMove {
  readonly relationshipId: Id;
  readonly changes: Readonly<Record<string, unknown>>;
}

export const peopleReorganization = tenantTable('people_reorganization', {
  /** The plan's name, as its author wrote it. */
  name: text('name').notNull(),
  effectiveDate: localDateColumn('effective_date').notNull(),
  state: enumColumn('state', REORGANIZATION_STATES).notNull(),
  operations: jsonb('operations').$type<readonly PlanOperation[]>().notNull().default([]),
  ...classified({
    moves: jsonb('moves').$type<readonly PlanMove[]>().notNull().default([]),
    appointments: jsonb('appointments').$type<readonly PlannedAppointment[]>().notNull().default([]),
    /** The appointments made when applied, by unit, for a cancellation. */
    appointmentIds: jsonb('appointment_ids').$type<Readonly<Record<string, Id>>>().notNull().default({}),
  }, 'employment'),
  /** The existing units the plan touches. */
  unitIds: jsonb('unit_ids').$type<readonly Id[]>().notNull().default([]),
  /** The units the plan created when applied, by `ref`. */
  created: jsonb('created').$type<Readonly<Record<string, Id>>>().notNull().default({}),
  batchId: idColumn('batch_id'),
  approvalCaseId: idColumn('approval_case_id'),
  note: text('note'),
  /** Why the plan went back to draft when it was revalidated (a copy key). */
  returnedFor: text('returned_for'),
  appliedAt: instantColumn('applied_at'),
  cancelledAt: instantColumn('cancelled_at'),
  cancelReason: text('cancel_reason'),
  /** The Host User who drafted it. */
  requestedBy: classified(text('requested_by').notNull(), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  index('people_reorganization_state_idx').on(table.organizationId, table.state, table.effectiveDate),
]);
