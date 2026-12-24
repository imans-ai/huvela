import { sql } from 'drizzle-orm';
import { integer, jsonb, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { benefitsContinuationOffer } from '../continuation/schema';
import { benefitsEnrolment } from '../enrolments/schema';
import type { EstimatedEntitlement } from '../entitlements/entitlements';

export const benefitsProviderFile = tenantTable('benefits_provider_file', {
  providerId: idColumn('provider_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  cutoff: localDateColumn('cutoff').notNull(),
  state: enumColumn('state', ['prepared', 'approved', 'exported', 'dispatched', 'closed']).notNull(),
  preparedBy: text('prepared_by').notNull(),
  approvedBy: text('approved_by'),
  dispatchReference: text('dispatch_reference'),
  version: integer('version').notNull().default(1),
});

export const benefitsProviderInstruction = tenantTable('benefits_provider_instruction', {
  fileId: idColumn('file_id').notNull(),
  enrolmentId: idColumn('enrolment_id').notNull(),
  enrolmentVersion: integer('enrolment_version').notNull(),
  kind: classified(enumColumn('kind', ['inclusion', 'exclusion', 'option_change', 'credit_order', 'dependant_add', 'dependant_remove', 'continuation']).notNull(), 'payroll_financial'),
  continuationOfferId: classified(idColumn('continuation_offer_id'), 'payroll_financial'),
  coverageUntil: classified(localDateColumn('coverage_until'), 'payroll_financial'),
  designationId: classified(idColumn('designation_id'), 'personal_identity'),
  requestedOn: classified(localDateColumn('requested_on').notNull(), 'payroll_financial'),
  option: classified(text('option_code').notNull(), 'payroll_financial'),
  state: classified(enumColumn('state', ['in_file', 'acknowledged', 'rejected', 'resent']).notNull(), 'payroll_financial'),
  retryOf: idColumn('retry_of'),
  periodFrom: localDateColumn('period_from'),
  periodTo: localDateColumn('period_to'),
  confirmedOn: classified(localDateColumn('confirmed_on'), 'payroll_financial'),
  responseReference: classified(text('response_reference'), 'payroll_financial'),
}, (table, { reference }) => [
  reference(table.fileId, benefitsProviderFile),
  reference(table.enrolmentId, benefitsEnrolment),
  reference(table.continuationOfferId, benefitsContinuationOffer),
  uniqueIndex('benefits_provider_instruction_original_unique').on(table.organizationId, table.enrolmentId, table.enrolmentVersion)
    .where(sql`${table.retryOf} is null and ${table.periodFrom} is null and ${table.continuationOfferId} is null`),
  uniqueIndex('benefits_provider_instruction_continuation_unique').on(table.organizationId, table.continuationOfferId)
    .where(sql`${table.retryOf} is null and ${table.continuationOfferId} is not null`),
  uniqueIndex('benefits_provider_instruction_retry_unique').on(table.organizationId, table.retryOf).where(sql`${table.retryOf} is not null`),
]);

export const benefitsCreditSnapshot = tenantTable('benefits_credit_snapshot', {
  enrolmentId: idColumn('enrolment_id').notNull(),
  instructionId: idColumn('instruction_id').notNull(),
  periodFrom: localDateColumn('period_from').notNull(),
  periodTo: localDateColumn('period_to').notNull(),
  value: classified(jsonb('value').$type<EstimatedEntitlement>().notNull(), 'payroll_financial'),
}, (table, { reference }) => [
  reference(table.enrolmentId, benefitsEnrolment),
  reference(table.instructionId, benefitsProviderInstruction),
  unique('benefits_credit_snapshot_period_unique').on(table.organizationId, table.enrolmentId, table.periodFrom, table.periodTo),
]);

export const benefitsProviderInvoice = tenantTable('benefits_provider_invoice', {
  providerId: idColumn('provider_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  reference: text('reference').notNull(),
  importRunId: idColumn('import_run_id'),
  periodFrom: localDateColumn('period_from').notNull(),
}, table => [unique('benefits_provider_invoice_reference_unique').on(table.organizationId, table.legalEntityId, table.providerId, table.reference)]);

export const INVOICE_RESOLUTIONS = ['credit_requested', 'accepted', 'corrected_here', 'no_effect'] as const;

export const benefitsInvoiceLine = tenantTable('benefits_invoice_line', {
  designationId: classified(idColumn('designation_id'), 'personal_identity'),
  invoiceId: idColumn('invoice_id').notNull(),
  enrolmentId: idColumn('enrolment_id').notNull(),
  option: classified(text('option_code').notNull(), 'payroll_financial'),
  amount: classified(text('amount').notNull(), 'payroll_financial'),
  copayment: classified(text('copayment'), 'payroll_financial'),
  currency: classified(text('currency').notNull(), 'payroll_financial'),
}, (table, { reference }) => [reference(table.invoiceId, benefitsProviderInvoice), reference(table.enrolmentId, benefitsEnrolment)]);

export const benefitsInvoiceVariance = tenantTable('benefits_invoice_variance', {
  invoiceId: idColumn('invoice_id').notNull(),
  enrolmentId: idColumn('enrolment_id').notNull(),
  kind: classified(enumColumn('kind', ['billed_not_enrolled', 'enrolled_not_billed', 'ended_still_billed', 'amount_mismatch', 'option_mismatch', 'dependant_mismatch']).notNull(), 'payroll_financial'),
  resolution: classified(enumColumn('resolution', INVOICE_RESOLUTIONS), 'payroll_financial'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [reference(table.invoiceId, benefitsProviderInvoice), reference(table.enrolmentId, benefitsEnrolment)]);
