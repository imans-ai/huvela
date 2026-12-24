/**
 * Tables of operation group `runs` of the `payroll` area, in the `huvela` schema (ADR 0013),
 * prefixed `payroll_`. Re-exported by the area's `schema.ts`.
 *
 * - `payroll_run`: a Payroll Run: Legal Entity, Pay Schedule, Pay Period (key, bounds, cut-off,
 *   payment date), Run Kind, an Individual Run's relationship, state and revision, the Processor
 *   Engagement copied when it opened, the publication and payment facts, the marks of the approval
 *   (case, sole authority, lock) and of each step. No personal data but, for an Individual Run, the
 *   relationship it is about. The result, publication and payment columns are filled by the
 *   `results` and `statements` groups.
 * - `payroll_preparer`: who prepared each revision and how, with the Person the user was linked to
 *   (everyone here is excluded from deciding its approval and from waiving its findings).
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { DEADLINE_STATES, PAYMENT_STATES, PREPARER_ACTS, PUBLICATION_STATES, RUN_STATES } from './domain/lifecycle';

/** The Processor Engagement as copied onto the run when it opened. */
export interface EngagementSnapshot {
  readonly engagementId: Id | null;
  readonly kind: 'external' | 'pack_engine' | 'none';
  readonly processorName: string | null;
}

export const payrollRun = tenantTable('payroll_run', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  payScheduleId: idColumn('pay_schedule_id').notNull(),
  periodKey: text('period_key').notNull(),
  periodFrom: localDateColumn('period_from').notNull(),
  periodTo: localDateColumn('period_to').notNull(),
  cutOff: localDateColumn('cut_off').notNull(),
  paymentDate: localDateColumn('payment_date').notNull(),
  /** The statutory latest payment date, when the pack's calendar gives one and its rule is settled. */
  paymentDeadline: localDateColumn('payment_deadline'),
  /** `known` with a date, `unconfirmed` when the pack's rule is not settled (no date), `none`. */
  paymentDeadlineStatus: enumColumn('payment_deadline_status', DEADLINE_STATES).notNull().default('none'),
  runKind: text('run_kind').notNull(),
  /** An Individual Run's relationship; `null` for a population run. */
  relationshipId: idColumn('relationship_id'),
  personId: idColumn('person_id'),
  triggerRef: text('trigger_ref'),
  ...classified({
    individualInputs: jsonb('individual_inputs').$type<Readonly<Record<string, unknown>>>(),
  }, 'payroll_financial'),
  state: enumColumn('state', RUN_STATES).notNull(),
  revision: integer('revision').notNull().default(1),
  engagement: jsonb('engagement').$type<EngagementSnapshot>().notNull(),
  publication: enumColumn('publication', PUBLICATION_STATES).notNull().default('not_started'),
  publicationReason: text('publication_reason'),
  payment: enumColumn('payment', PAYMENT_STATES).notNull().default('unknown'),
  paymentReason: text('payment_reason'),
  approvalCaseId: idColumn('approval_case_id'),
  soleAuthority: boolean('sole_authority').notNull().default(false),
  lockId: idColumn('lock_id'),
  submittedAt: instantColumn('submitted_at'),
  submittedBy: text('submitted_by'),
  approvedAt: instantColumn('approved_at'),
  approvedBy: text('approved_by'),
  handedOffAt: instantColumn('handed_off_at'),
  resultReceivedAt: instantColumn('result_received_at'),
  resultAcceptedAt: instantColumn('result_accepted_at'),
  resultAcceptedBy: text('result_accepted_by'),
  closedAt: instantColumn('closed_at'),
  closedBy: text('closed_by'),
  cancelledReason: text('cancelled_reason'),
  /** Changes the approval effect found since submission, shown on the run. */
  changedSinceSubmission: jsonb('changed_since_submission').$type<readonly string[]>().notNull().default([]),
  version: integer('version').notNull().default(1),
  updatedAt: instantColumn('updated_at'),
}, table => [
  index('payroll_run_entity_period_idx').on(table.organizationId, table.legalEntityId, table.periodFrom),
  index('payroll_run_schedule_idx').on(table.organizationId, table.payScheduleId, table.periodKey, table.runKind),
  index('payroll_run_state_idx').on(table.organizationId, table.state),
  uniqueIndex('payroll_run_individual_trigger_uq').on(table.organizationId, table.runKind, table.relationshipId, table.triggerRef)
    .where(sql`${table.relationshipId} is not null and ${table.triggerRef} is not null`),
]);

export const payrollPreparer = tenantTable('payroll_preparer', {
  runId: idColumn('run_id').notNull(),
  revision: integer('revision').notNull(),
  userId: text('user_id').notNull(),
  /** The Person the user was linked to when they acted; `null` for a user linked to none. */
  personId: idColumn('person_id'),
  act: enumColumn('act', PREPARER_ACTS).notNull(),
  at: instantColumn('at').notNull(),
}, (table, { reference }) => [
  reference(table.runId, payrollRun),
  unique('payroll_preparer_act_unique').on(table.organizationId, table.runId, table.revision, table.userId, table.act),
]);
