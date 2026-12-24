/**
 * Tables of operation group `positions` of the `org` area, in the `huvela` schema (ADR 0013, ADR
 * 0017), prefixed `org_`. Re-exported by the area's `schema.ts`.
 *
 * - `org_position`: a Position, a headcount slot that exists whether or not someone holds it, with
 *   a number unique per Organization. A Position created from a People Budget line
 *   (`createPlannedPositions`, ADR 0164) keeps the budget version and line it came from as opaque
 *   references (compensation's ids, in a higher range: no foreign key), at most one Position per
 *   line.
 * - `org_position_version`: the Timeline `org.position`: title, Organisational Unit, Job,
 *   Establishment, capacity in full-time equivalents (an exact decimal text such as `'1'` or
 *   `'0.5'`), the stored state (`planned`, `open`, `frozen`, `closed`) and the handover overlap date
 *   (until that day, inclusive, holders may exceed the capacity while one hands over to the next).
 *
 * "Filled" is never stored: it is derived from the Assignments that reference the Position. No
 * column names a person or a manager (ADR 0016, ADR 0017). The Establishment belongs to the
 * `structure` kernel module and is checked through its entry point, not by a foreign key. The
 * Assignment's foreign key to `org_position` is declared on `people_assignment`.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { timelineTable } from '../../../kernel/timeline';
import { orgJob, orgUnit } from '../structure/schema';

/** The stored states of a Position (ADR 0017). "Filled" is derived, never one of them. */
export const POSITION_STATES = ['planned', 'open', 'frozen', 'closed'] as const;
export type PositionState = (typeof POSITION_STATES)[number];

export const orgPosition = tenantTable('org_position', {
  /** The Position's number, unique per Organization (`P-00042`). */
  number: text('number').notNull(),
  version: integer('version').notNull().default(1),
  /** The People Budget version the Position was planned from; `null` for any other Position. */
  budgetVersionRef: text('budget_version_ref'),
  /** The People Budget line the Position was planned from, unique per Organization; `null` otherwise. */
  budgetLineRef: text('budget_line_ref'),
}, table => [
  unique('org_position_number_unique').on(table.organizationId, table.number),
  uniqueIndex('org_position_budget_line_unique').on(table.organizationId, table.budgetLineRef).where(sql`"budget_line_ref" is not null`),
  check('org_position_budget_ref_check', sql`("budget_line_ref" is null) = ("budget_version_ref" is null)`),
]);

/** The attributes of a Position that change over time (ADR 0006). */
export const orgPositionVersion = timelineTable('org_position_version', {
  title: text('title').notNull(),
  unitId: idColumn('unit_id').notNull(),
  jobId: idColumn('job_id').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  /** Full-time equivalents, an exact decimal text (`'1'`, `'0.5'`, `'3'`). */
  capacity: text('capacity').notNull(),
  state: enumColumn('state', POSITION_STATES).notNull(),
  /** Until this day (inclusive) holders may exceed the capacity, for a handover; `null`: no overlap. */
  overlapUntil: localDateColumn('overlap_until'),
}, (table, { reference }) => [
  reference(table.subjectId, orgPosition),
  reference(table.unitId, orgUnit),
  reference(table.jobId, orgJob),
  index('org_position_version_unit_idx').on(table.organizationId, table.unitId),
  index('org_position_version_job_idx').on(table.organizationId, table.jobId),
]);
