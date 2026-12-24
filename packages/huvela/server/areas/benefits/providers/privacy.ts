/**
 * Processing Registry declarations of operation group `providers` of the `benefits` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { benefitsCreditSnapshot as credit, benefitsInvoiceLine as line, benefitsInvoiceVariance as variance, benefitsProviderInstruction as i, benefitsProviderInvoice as invoice } from './schema';

export const privacy = [{
  activity: 'benefits.provider_instructions',
  purposeKey: 'huvela.benefits.privacy.provider_instructions',
  dataClasses: ['payroll_financial', 'personal_identity'],
  tables: [i],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ enrolmentId: i.enrolmentId, kind: i.kind, state: i.state, requestedOn: i.requestedOn, confirmedOn: i.confirmedOn,
      designationId: i.designationId, continuationOfferId: i.continuationOfferId, coverageUntil: i.coverageUntil })
      .from(i).innerJoin(e, and(eq(e.organizationId, i.organizationId), eq(e.id, i.enrolmentId)))
      .where(and(eq(i.organizationId, ctx.organization.id), eq(e.personId, personId)));
  },
}, {
  activity: 'benefits.credit_snapshots',
  purposeKey: 'huvela.benefits.privacy.provider_instructions',
  dataClasses: ['payroll_financial'],
  tables: [credit],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ periodFrom: credit.periodFrom, periodTo: credit.periodTo, value: credit.value }).from(credit)
      .innerJoin(e, and(eq(e.organizationId, credit.organizationId), eq(e.id, credit.enrolmentId)))
      .where(and(eq(credit.organizationId, ctx.organization.id), eq(e.personId, personId)));
  },
}, {
  activity: 'benefits.provider_invoices',
  purposeKey: 'huvela.benefits.privacy.provider_instructions',
  dataClasses: ['payroll_financial', 'personal_identity'],
  tables: [invoice, line, variance],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    const lines = await ctx.tx.select({ invoiceId: line.invoiceId, amount: line.amount, copayment: line.copayment, currency: line.currency, option: line.option, designationId: line.designationId })
      .from(line).innerJoin(e, and(eq(e.organizationId, line.organizationId), eq(e.id, line.enrolmentId)))
      .where(and(eq(line.organizationId, ctx.organization.id), eq(e.personId, personId)));
    const variances = await ctx.tx.select({ invoiceId: variance.invoiceId, kind: variance.kind, resolution: variance.resolution })
      .from(variance).innerJoin(e, and(eq(e.organizationId, variance.organizationId), eq(e.id, variance.enrolmentId)))
      .where(and(eq(variance.organizationId, ctx.organization.id), eq(e.personId, personId)));
    return { lines, variances };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
