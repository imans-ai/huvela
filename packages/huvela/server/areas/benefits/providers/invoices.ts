import { and, desc, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { parseUpload } from '../../../kernel/import';
import { Money } from '../../../kernel/quantities';
import { LocalDate } from '../../../kernel/time';
import { dependantCoverageOn, lastChange } from '../enrolments/enrolments';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { estimate } from '../entitlements/entitlements';
import { plansOn } from '../plans/plans';
import { MANAGE, VIEW, providerFileKind, refuse, requirePermission } from '../shared';
import { INVOICE_RESOLUTIONS, benefitsCreditSnapshot as credit, benefitsInvoiceLine as line, benefitsProviderInvoice as invoice, benefitsInvoiceVariance as variance } from './schema';

export const invoiceLineInput = z.strictObject({
  beneficiaryReference: Id.schema,
  designationReference: Id.schema.optional(),
  option: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  amount: z.string().regex(/^\d{1,12}(?:\.\d{1,4})?$/),
  copayment: z.string().regex(/^\d{1,12}(?:\.\d{1,4})?$/).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

export const invoiceMetadata = z.strictObject({
  providerId: Id.schema,
  legalEntityId: Id.schema,
  reference: z.string().trim().regex(/^[a-zA-Z0-9._/-]{1,100}$/),
  from: LocalDate.schema,
});
const summary = invoiceMetadata.extend({ lines: z.array(invoiceLineInput).max(1000), importRunId: Id.schema.optional() });

const enrolmentSubject = (row: typeof e.$inferSelect) => ({ personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });
const subject = { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId };
const joinEnrolment = and(eq(variance.organizationId, e.organizationId), eq(variance.enrolmentId, e.id));

const invoiceHeaders = ['beneficiary_reference', 'option', 'amount', 'currency'] as const;
const invoiceLayouts = [invoiceHeaders, [...invoiceHeaders, 'designation_reference'],
  [...invoiceHeaders, 'copayment'], [...invoiceHeaders, 'designation_reference', 'copayment']] as const;

/** Closed benefits.invoice layout. The raw upload never enters generic import staging or storage. */
export const intakeProviderInvoice = defineCommand('benefits.intakeProviderInvoice', async (ctx, input: z.input<typeof invoiceMetadata> & {
  file: { name: string; bytes: Uint8Array };
}) => {
  requirePermission(ctx, MANAGE);
  const { file, ...metadata } = input;
  const parsed = parseUpload(file.name, file.bytes);
  if ('failure' in parsed) throw refuse('invalid_input', 'invalid_invoice_file');
  const { header, rows, decimalComma } = parsed.file;
  if (!invoiceLayouts.some(layout => header.length === layout.length && layout.every((key, index) => header[index] === key))) {
    throw refuse('invalid_input', 'invalid_invoice_columns');
  }
  if (rows.length > 1000 || rows.some(({ cells }) => cells.length !== header.length)) {
    throw refuse('invalid_input', 'invalid_invoice_rows');
  }
  const designation = header.indexOf('designation_reference');
  const copayment = header.indexOf('copayment');
  const decimal = (cell: string) => decimalComma ? cell.replace(',', '.') : cell;
  return reconcileProviderInvoice(ctx, { ...metadata, lines: rows.map(({ cells }) => ({
    beneficiaryReference: cells[0] ?? '', option: cells[1] ?? '', amount: decimal(cells[2] ?? ''), currency: cells[3] ?? '',
    designationReference: cells[designation] || undefined,
    copayment: cells[copayment] ? decimal(cells[copayment]) : undefined,
  })) });
});

/** Reconcile one full monthly invoice of aggregate charges, never a claim or service record. */
export const reconcileProviderInvoice = defineCommand('benefits.reconcileProviderInvoice', async (ctx, raw: z.input<typeof summary>) => {
  requirePermission(ctx, MANAGE);
  const parsed = summary.safeParse(raw);
  if (!parsed.success) throw refuse('invalid_input', 'invalid_invoice_summary');
  const { providerId, legalEntityId, reference, from, lines, importRunId } = parsed.data;
  if (from !== LocalDate.startOfMonth(from)) throw refuse('invalid_input', 'invalid_invoice_period');
  const to = LocalDate.endOfMonth(from);
  const billed = new Map<Id, typeof lines>();
  const keys = new Set<string>();
  for (const item of lines) {
    const key = `${item.beneficiaryReference}:${item.designationReference ?? ''}`;
    if (keys.has(key)) throw refuse('invalid_input', 'duplicate_invoice_beneficiary');
    keys.add(key);
    const group = billed.get(item.beneficiaryReference) ?? [];
    group.push(item);
    billed.set(item.beneficiaryReference, group);
  }
  const organizationId = ctx.organization.id;
  const plans = (await plansOn(ctx, { legalEntityId, date: from })).filter(plan => plan.terms.providerId === providerId);
  if (plans.length === 0) throw refuse('invalid_input', 'wrong_provider');
  const byPlan = new Map(plans.map(plan => [plan.id, plan]));
  const rows = await ctx.tx.select().from(e).where(and(eq(e.organizationId, organizationId), eq(e.legalEntityId, legalEntityId), lte(e.from, to))).orderBy(e.id).for('update');
  const totals: (typeof line.$inferInsert)[] = [];
  const differences: (typeof variance.$inferInsert)[] = [];
  const [saved] = await ctx.tx.insert(invoice).values({ organizationId, providerId, legalEntityId, reference, periodFrom: from, importRunId }).onConflictDoNothing().returning();
  if (!saved) throw refuse('domain_rule_violated', 'invoice_already_reconciled');
  for (const row of rows) {
    const plan = byPlan.get(row.planId);
    if (!plan) continue;
    const items = billed.get(row.id) ?? [];
    if (!items.length && row.requestState !== 'approved') continue;
    await authorize(ctx, { capability: MANAGE, subject: enrolmentSubject(row), classes: ['payroll_financial'] });
    const on = LocalDate.max(row.from, from);
    const change = await lastChange(ctx, row.id, on);
    const report = (kind: typeof variance.$inferSelect['kind']) => {
      differences.push({ organizationId, invoiceId: saved.id, enrolmentId: row.id, kind });
    };
    if (!items.some(item => !item.designationReference)) {
      if (row.requestState === 'approved' && (!change || change.participation === 'active')) report('enrolled_not_billed');
    }
    billed.delete(row.id);
    const covered = await dependantCoverageOn(ctx, row.id, on);
    if ((covered.size > 0 && row.requestState === 'approved' && (!change || change.participation === 'active')) || items.some(item => item.designationReference)) {
      await authorize(ctx, { capability: MANAGE, subject: enrolmentSubject(row), classes: ['personal_identity', 'payroll_financial'] });
      const billedDependants = new Set(items.flatMap(item => item.designationReference ? [item.designationReference] : []));
      if ([...covered].some(id => !billedDependants.has(id)) && row.requestState === 'approved' && (!change || change.participation === 'active')) report('dependant_mismatch');
    }
    for (const item of items) {
      if (item.designationReference && !covered?.has(item.designationReference)) throw refuse('invalid_input', 'unknown_invoice_beneficiary');
      if (item.currency !== plan.terms.currency) throw refuse('invalid_input', 'invoice_currency_mismatch');
      totals.push({ organizationId, invoiceId: saved.id, enrolmentId: row.id, designationId: item.designationReference ?? null,
        option: item.option, amount: item.amount, copayment: item.copayment, currency: item.currency });
      if (row.requestState !== 'approved' || change?.participation === 'suspended') report('billed_not_enrolled');
      else if (change?.participation === 'ended') report('ended_still_billed');
      else {
        if (item.option !== (change?.option ?? row.option)) report('option_mismatch');
        if (item.designationReference) continue;
        const [snapshot] = await ctx.tx.select({ value: credit.value }).from(credit).where(and(eq(credit.organizationId, organizationId), eq(credit.enrolmentId, row.id), eq(credit.periodFrom, from), eq(credit.periodTo, to)));
        const expected = snapshot?.value ?? await estimate(ctx, row, { from, to });
        if (expected?.state === 'estimated' && Money.parse((expected.credit ?? expected.employer).amount, item.currency).compare(Money.parse(item.amount, item.currency)) !== 0) report('amount_mismatch');
      }
    }
  }
  if (billed.size > 0) throw refuse('invalid_input', 'unknown_invoice_beneficiary');
  const recorded = totals.length ? await ctx.tx.insert(line).values(totals).returning({ id: line.id }) : [];
  const found = differences.length ? await ctx.tx.insert(variance).values(differences).returning({ id: variance.id }) : [];
  await recordAuditEvent(ctx, { action: 'benefits.provider_invoice.reconciled', subject: { kind: providerFileKind, id: saved.id, legalEntityId }, changes: [
    { table: invoice, id: saved.id, fields: [invoice.periodFrom, invoice.importRunId] },
    ...recorded.map(item => ({ table: line, id: item.id, fields: [line.amount, line.copayment, line.currency, line.option, line.designationId] })),
    ...found.map(item => ({ table: variance, id: item.id, fields: [variance.kind] })),
  ] });
  return saved;
});

/** Billed totals, not authority to deduct. No beneficiary or service-level data is returned. */
export const invoiceCopaymentTotals = defineQuery('benefits.invoiceCopaymentTotals', async (ctx, input: { invoiceId: Id }) => {
  const rows = await readWithAccess(ctx, { capability: VIEW, subjectKind: providerFileKind, subject, tables: [line, e],
    fields: { personId: ['payroll_financial'] },
    query: ({ where, select }) => ctx.tx.select({ id: line.id, personId: e.personId, copayment: line.copayment, currency: line.currency, ...select })
      .from(line).innerJoin(e, and(eq(line.organizationId, e.organizationId), eq(line.enrolmentId, e.id)))
      .where(and(eq(line.organizationId, ctx.organization.id), eq(line.invoiceId, input.invoiceId), where)).orderBy(e.personId, line.currency) });
  const totals = new Map<string, { personId: Id; money: Money }>();
  for (const row of rows) {
    if (!row.personId || !row.copayment || !row.currency) continue;
    const key = `${row.personId}:${row.currency}`;
    const amount = Money.parse(row.copayment, row.currency);
    const prior = totals.get(key);
    totals.set(key, { personId: row.personId, money: prior ? prior.money.plus(amount) : amount });
  }
  return [...totals.values()].map(({ personId, money }) => ({ personId, ...money.toJSON() }));
});

export const invoiceVariances = defineQuery('benefits.invoiceVariances', async (ctx, input: { invoiceId?: Id }) =>
  readWithAccess(ctx, { capability: VIEW, subjectKind: providerFileKind, subject, tables: [variance, e],
    query: ({ where, select }) => ctx.tx.select({ id: variance.id, kind: variance.kind, resolution: variance.resolution, version: variance.version, ...select })
      .from(variance).innerJoin(e, joinEnrolment).where(and(eq(variance.organizationId, ctx.organization.id),
        input.invoiceId ? eq(variance.invoiceId, input.invoiceId) : undefined, where)).orderBy(desc(variance.createdAt), variance.id).limit(100) }));

export const resolveInvoiceVariance = defineCommand('benefits.resolveInvoiceVariance', async (ctx, input: { varianceId: Id; resolution: typeof INVOICE_RESOLUTIONS[number] }) => {
  requirePermission(ctx, MANAGE);
  if (!INVOICE_RESOLUTIONS.includes(input.resolution)) throw refuse('invalid_input', 'invalid_invoice_resolution');
  const where = and(eq(variance.organizationId, ctx.organization.id), eq(variance.id, input.varianceId));
  const [result] = await ctx.tx.select({ row: variance, enrolment: e }).from(variance).innerJoin(e, joinEnrolment).where(where).for('update');
  if (!result) throw refuse('not_found', 'invoice_variance_not_found');
  await authorize(ctx, { capability: MANAGE, subject: enrolmentSubject(result.enrolment), classes: ['payroll_financial'] });
  ctx.expectVersion(result.row.version);
  if (result.row.resolution) throw refuse('domain_rule_violated', 'invoice_variance_resolved');
  await ctx.tx.update(variance).set({ resolution: input.resolution, version: result.row.version + 1 }).where(where);
  const { personId, relationshipId, legalEntityId } = enrolmentSubject(result.enrolment);
  await recordAuditEvent(ctx, { action: 'benefits.invoice_variance.resolved', subject: { kind: providerFileKind, id: result.row.invoiceId, personId, employmentRelationshipId: relationshipId, legalEntityId },
    changes: [{ table: variance, id: result.row.id, fields: [variance.resolution] }] });
});
