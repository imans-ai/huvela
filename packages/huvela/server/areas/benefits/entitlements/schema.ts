/**
 * Tables of operation group `entitlements` of the `benefits` area, in the `huvela` schema (ADR
 * 0013), prefixed `benefits_`. Re-exported by the area's `schema.ts`.
 */
import { jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { benefitsEnrolment } from '../enrolments/schema';

export const benefitsContributionSnapshot = tenantTable('benefits_contribution_snapshot', {
  enrolmentId: idColumn('enrolment_id').notNull(),
  inputSetId: idColumn('input_set_id').notNull(),
  runId: idColumn('run_id').notNull(),
  periodFrom: localDateColumn('period_from').notNull(),
  periodTo: localDateColumn('period_to').notNull(),
  amount: classified(text('amount').notNull(), 'payroll_financial'),
  currency: classified(text('currency').notNull(), 'payroll_financial'),
  evidence: classified(jsonb('evidence').$type<Readonly<Record<string, unknown>>>().notNull(), 'payroll_financial'),
}, (table, { reference }) => [reference(table.enrolmentId, benefitsEnrolment),
  unique('benefits_contribution_snapshot_set_unique').on(table.organizationId, table.inputSetId, table.enrolmentId)]);

export const benefitsChildcareReceipt = tenantTable('benefits_childcare_receipt', {
  enrolmentId: idColumn('enrolment_id').notNull(),
  dependantId: classified(idColumn('dependant_id').notNull(), 'personal_identity'),
  receiptId: classified(idColumn('receipt_id').notNull(), 'payroll_financial'),
  receiptHash: classified(text('receipt_hash').notNull(), 'payroll_financial'),
  expenseOn: classified(localDateColumn('expense_on').notNull(), 'payroll_financial'),
  month: localDateColumn('month').notNull(),
  amount: classified(text('amount').notNull(), 'payroll_financial'),
  currency: classified(text('currency').notNull(), 'payroll_financial'),
  evidence: classified(jsonb('evidence').$type<Readonly<Record<string, string>>>().notNull(), 'payroll_financial'),
}, (table, { reference }) => [reference(table.enrolmentId, benefitsEnrolment),
  unique('benefits_childcare_receipt_document_unique').on(table.organizationId, table.receiptId),
  unique('benefits_childcare_receipt_hash_unique').on(table.organizationId, table.receiptHash),
  unique('benefits_childcare_receipt_month_unique').on(table.organizationId, table.dependantId, table.month)]);
