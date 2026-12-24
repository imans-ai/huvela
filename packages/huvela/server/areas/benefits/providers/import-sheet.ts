import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { type CellValue, type RowPlan, type SheetColumn, type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import { LocalDate } from '../../../kernel/time';
import { benefitsEnrolment as enrolment } from '../enrolments/schema';
import { dependantCoverageOn } from '../enrolments/enrolments';
import { plansOn } from '../plans/plans';
import { MANAGE, providerFileKind, refuse } from '../shared';
import { invoiceLineInput, invoiceMetadata, reconcileProviderInvoice } from './invoices';
import { benefitsProviderInvoice as invoice } from './schema';

const column = (code: string, type: SheetColumn['type'], dataClass: SheetColumn['dataClass'], required = true): SheetColumn =>
  ({ code, type, dataClass, required, headerKey: `huvela.benefits.invoice_sheet.${code}` });

const columns = [column('provider_id', 'text', null), column('legal_entity_id', 'text', null), column('reference', 'text', null),
  column('period_from', 'date', null), column('row_number', 'integer', null), column('beneficiary_reference', 'text', 'payroll_financial'),
  column('option', 'text', 'payroll_financial'), column('amount', 'decimal', 'payroll_financial'), column('currency', 'text', 'payroll_financial'),
  column('designation_reference', 'text', 'personal_identity', false), column('copayment', 'decimal', 'payroll_financial', false)];

function invoiceRow(values: Readonly<Record<string, CellValue>>) {
  const metadata = invoiceMetadata.safeParse({ providerId: values.provider_id, legalEntityId: values.legal_entity_id, reference: values.reference, from: values.period_from });
  const line = invoiceLineInput.safeParse({ beneficiaryReference: values.beneficiary_reference, designationReference: values.designation_reference || undefined,
    option: values.option, amount: values.amount, copayment: values.copayment || undefined, currency: values.currency });
  if (!metadata.success || !line.success || !/^[1-9]\d{0,3}$/.test(String(values.row_number)) || metadata.data.from !== LocalDate.startOfMonth(metadata.data.from)) {
    throw refuse('invalid_input', 'invalid_invoice_summary');
  }
  return { metadata: metadata.data, line: line.data };
}

export const invoiceSheet: SheetDefinition = {
  code: 'benefits.invoice', module: 'benefits', labelKey: 'huvela.benefits.invoice_sheet.title', modes: ['changes'],
  columns, matchKeys: ['row_number'], jobPermissions: [MANAGE, 'huvela.payroll_financial.read'],
  inspectUpload({ header, rows, decimalComma }) {
    if (new Set(header).size !== header.length || header.some(key => !columns.some(column => column.code === key))
      || columns.some(column => column.required && !header.includes(column.code))) throw refuse('invalid_input', 'invalid_invoice_columns');
    if (rows.length === 0 || rows.length > 1000 || rows.some(row => row.cells.length !== header.length)) throw refuse('invalid_input', 'invalid_invoice_rows');
    for (const row of rows) {
      invoiceRow(Object.fromEntries(header.map((key, i) => [key, decimalComma && (key === 'amount' || key === 'copayment')
        ? row.cells[i]?.replace(',', '.') ?? ''
        : row.cells[i] ?? ''])));
    }
  },
  async plan(ctx, rows, context) {
    let batch: { metadata: ReturnType<typeof invoiceRow>['metadata']; lines: ReturnType<typeof invoiceRow>['line'][]; keys: Set<string> } | undefined;
    return planRows(rows, async ({ values }): Promise<RowPlan> => {
      const { metadata, line } = invoiceRow(values);
      const { legalEntityId, providerId, reference, from } = metadata;
      if (batch && JSON.stringify(batch.metadata) !== JSON.stringify(metadata)) throw refuse('invalid_input', 'invalid_invoice_summary');
      const [row] = await ctx.tx.select().from(enrolment).where(and(eq(enrolment.organizationId, ctx.organization.id),
        eq(enrolment.id, line.beneficiaryReference), eq(enrolment.legalEntityId, legalEntityId)));
      const [plan] = row ? await plansOn(ctx, { legalEntityId, planId: row.planId, date: from }) : [];
      if (!row || plan?.terms.providerId !== providerId || row.from > LocalDate.endOfMonth(from)) throw refuse('invalid_input', 'unknown_invoice_beneficiary');
      await authorize(ctx, { capability: MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId },
        classes: line.designationReference ? ['payroll_financial', 'personal_identity'] : ['payroll_financial'] });
      if (line.currency !== plan.terms.currency) throw refuse('invalid_input', 'invoice_currency_mismatch');
      if (line.designationReference && !(await dependantCoverageOn(ctx, row.id, LocalDate.max(from, row.from))).has(line.designationReference)) {
        throw refuse('invalid_input', 'unknown_invoice_beneficiary');
      }
      const key = `${row.id}:${line.designationReference ?? ''}`;
      const subject = { personId: row.personId, legalEntityId };
      if (batch) {
        if (batch.keys.has(key)) throw refuse('invalid_input', 'duplicate_invoice_beneficiary');
        batch.keys.add(key);
        batch.lines.push(line);
        // One creation step reconciles the full invoice, including all the subsequent beneficiary rows.
        return { action: 'unchanged', ref: { kind: 'benefits_enrolment', id: row.id, version: null }, subject };
      }
      const [existing] = await ctx.tx.select({ id: invoice.id }).from(invoice).where(and(eq(invoice.organizationId, ctx.organization.id),
        eq(invoice.providerId, providerId), eq(invoice.legalEntityId, legalEntityId), eq(invoice.reference, reference)));
      if (existing) throw refuse('domain_rule_violated', 'invoice_already_reconciled');
      batch = { metadata, lines: [line], keys: new Set([key]) };
      return { action: 'create', subject, step: commandStep(reconcileProviderInvoice, { ...metadata, importRunId: context.runId, lines: batch.lines },
        { created: result => ({ kind: providerFileKind, id: result.id }) }) };
    });
  },
};
