/**
 * Processing Registry declarations of operation group `enrolments` of the `benefits` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { benefitsEnrolment as e, benefitsEnrolmentChange as c } from './schema';

export const privacy = [{
  activity: 'benefits.enrolments',
  purposeKey: 'huvela.benefits.privacy.enrolments',
  dataClasses: ['employment', 'payroll_financial', 'personal_identity'],
  tables: [e, c],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    const scope = and(eq(e.organizationId, ctx.organization.id), eq(e.personId, personId));
    return {
      enrolments: await ctx.tx.select({ id: e.id, planId: e.planId, option: e.option, from: e.from, requestState: e.requestState, authorisationId: e.authorisationId }).from(e).where(scope),
      changes: await ctx.tx.select({ enrolmentId: c.enrolmentId, from: c.from, participation: c.participation, kind: c.kind, option: c.option, reason: c.reason, designationId: c.designationId })
        .from(e).innerJoin(c, and(eq(c.organizationId, e.organizationId), eq(c.enrolmentId, e.id))).where(scope),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
