/**
 * Processing Registry declarations of operation group `entitlements` of the `benefits` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { benefitsChildcareReceipt as r, benefitsContributionSnapshot as s } from './schema';

export const privacy = [{
  activity: 'benefits.contribution_snapshots',
  purposeKey: 'huvela.benefits.privacy.enrolments',
  dataClasses: ['payroll_financial'],
  tables: [s],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ amount: s.amount, currency: s.currency, periodFrom: s.periodFrom, periodTo: s.periodTo, evidence: s.evidence })
      .from(s).innerJoin(e, and(eq(e.organizationId, s.organizationId), eq(e.id, s.enrolmentId)))
      .where(and(eq(s.organizationId, ctx.organization.id), eq(e.personId, personId)));
  },
}, {
  activity: 'benefits.childcare_receipts',
  purposeKey: 'huvela.benefits.privacy.enrolments',
  dataClasses: ['payroll_financial', 'personal_identity'],
  tables: [r],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ expenseOn: r.expenseOn, receiptId: r.receiptId, dependantId: r.dependantId, amount: r.amount, currency: r.currency, evidence: r.evidence })
      .from(r).innerJoin(e, and(eq(e.organizationId, r.organizationId), eq(e.id, r.enrolmentId)))
      .where(and(eq(r.organizationId, ctx.organization.id), eq(e.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
