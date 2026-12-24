/**
 * Tables of operation group `adjustments` of the `pay` area, in the `huvela` schema (ADR 0013),
 * prefixed `pay_`. Re-exported by the area's `schema.ts`.
 *
 * - `pay_adjustment`: one Collective Adjustment (ADR 0170): the Legal Entity, the agreement, clause
 *   and Clause Version it applies (the `rules` kernel's records, checked through its entry point,
 *   so no foreign key), the effect date (the data-base) and the previous one, the clause's terms as
 *   read when it was planned, the pack and release that planned it, its state `draft → previewed →
 *   pending → applied | withdrawn`, its Approval Case and the Movement Batch it became. No personal
 *   data.
 * - `pay_adjustment_row`: one row per relationship of the frozen population: its state
 *   (`resolved | needs_review | excluded`) and why, the base pay before and on the effect date, the
 *   planned and proposed amounts, the explanation, the earlier raises it offsets, the later
 *   intervals it rebuilds, the base pay it was planned on (for the staleness check), the leaver
 *   mark, the revision note, other areas' warnings and the Movement that applied it. Amounts,
 *   explanation, offsets and intervals are Data Class `compensation`.
 * - `pay_lapsed_clause`: the decision on a typed `pay` clause of an agreement that ended with no
 *   successor, per Legal Entity: continue it as a Company Policy from a date, stop it from a date,
 *   or keep it provisionally until a review date. No personal data.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { PAY_UNITS } from '../base/domain/base-pay';
import { ADJUSTMENT_STATES, type BasisSegment, LAPSED_DECISIONS } from './domain/adjustment';
import { type ExplanationLine, ROW_STATES, type ReadjustmentClause, type RowOffset, type RowSegment, type RowWarning } from './ports';

export const payAdjustment = tenantTable('pay_adjustment', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  agreementId: idColumn('agreement_id').notNull(),
  clauseId: idColumn('clause_id').notNull(),
  clauseVersionId: idColumn('clause_version_id').notNull(),
  /** The agreement's title and the clause's number, as shown when it was planned. */
  title: text('title').notNull(),
  effectDate: localDateColumn('effect_date').notNull(),
  previousDataBase: localDateColumn('previous_data_base').notNull(),
  /** The clause's terms as the planner read them, in their wire form. */
  terms: jsonb('terms').$type<ReadjustmentClause>().notNull(),
  packCode: text('pack_code').notNull(),
  packRelease: text('pack_release').notNull(),
  state: enumColumn('state', ADJUSTMENT_STATES).notNull(),
  /** The effect date was before the day it was planned: applying it rebuilds past intervals. */
  retroactive: boolean('retroactive').notNull().default(false),
  approvalCaseId: idColumn('approval_case_id'),
  movementBatchId: idColumn('movement_batch_id'),
  requestedBy: text('requested_by').notNull(),
  previewedAt: instantColumn('previewed_at'),
  submittedAt: instantColumn('submitted_at'),
  appliedAt: instantColumn('applied_at'),
  /** Why it was withdrawn, or why its case returned it to draft. */
  note: text('note'),
  version: integer('version').notNull().default(1),
}, table => [
  index('pay_adjustment_legal_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
  index('pay_adjustment_clause_version_idx').on(table.organizationId, table.clauseVersionId),
]);

export const payAdjustmentRow = tenantTable('pay_adjustment_row', {
  adjustmentId: idColumn('adjustment_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  state: enumColumn('state', ROW_STATES).notNull(),
  /** Why the row is left for review or excluded (`not_covered`, `proportionality_missing`, `stale`, a base pay refusal). */
  reason: text('reason'),
  ...classified({
    oldAmount: text('old_amount'),
    plannedAmount: text('planned_amount'),
    proposedAmount: text('proposed_amount'),
    explanation: jsonb('explanation').$type<readonly ExplanationLine[]>().notNull().default([]),
    offsets: jsonb('offsets').$type<readonly RowOffset[]>().notNull().default([]),
    segments: jsonb('segments').$type<readonly RowSegment[]>().notNull().default([]),
    basis: jsonb('basis').$type<readonly BasisSegment[]>().notNull().default([]),
    note: text('note'),
  }, 'compensation'),
  currency: text('currency'),
  payUnit: enumColumn('pay_unit', PAY_UNITS),
  /** Ended on or after the effect date: a Period Impact and no Movement. */
  leaver: boolean('leaver').notNull().default(false),
  endedOn: localDateColumn('ended_on'),
  revised: boolean('revised').notNull().default(false),
  /** Other areas' warnings (compensation's range review); they never block. */
  warnings: jsonb('warnings').$type<readonly RowWarning[]>().notNull().default([]),
  movementId: idColumn('movement_id'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.adjustmentId, payAdjustment),
  unique('pay_adjustment_row_relationship_unique').on(table.organizationId, table.adjustmentId, table.relationshipId),
  index('pay_adjustment_row_person_idx').on(table.organizationId, table.personId),
]);

export const payLapsedClause = tenantTable('pay_lapsed_clause', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  agreementId: idColumn('agreement_id').notNull(),
  clauseId: idColumn('clause_id').notNull(),
  parameterKey: text('parameter_key').notNull(),
  /** The first day after the agreement's term. */
  lapsedOn: localDateColumn('lapsed_on').notNull(),
  decision: enumColumn('decision', LAPSED_DECISIONS).notNull(),
  /** `continue_as_policy` and `stop_from`: the first day it holds. */
  fromDate: localDateColumn('from_date'),
  /** `provisional_pending_successor`: when to look again. */
  reviewOn: localDateColumn('review_on'),
  note: text('note'),
  decidedBy: text('decided_by').notNull(),
  decidedAt: instantColumn('decided_at').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('pay_lapsed_clause_unique').on(table.organizationId, table.legalEntityId, table.clauseId),
]);
