import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineStream } from '../../../kernel/periods';
import type { LocalDate } from '../../../kernel/time';
import { benefitsEnrolment as enrolment } from '../enrolments/schema';
import { benefitsCreditSnapshot as credit } from './schema';

export const benefitCreditStream = defineStream('benefits.credit_order');

/** Internal Payroll source read, limited to the relationships that Payroll has put on its run. */
export async function inputFacts(ctx: OperationContext, input: {
  legalEntityId: Id; period: { from: LocalDate; to: LocalDate }; relationshipIds: readonly Id[];
}) {
  if (input.relationshipIds.length === 0) return [];
  return ctx.tx.select({ snapshotId: credit.id, relationshipId: enrolment.relationshipId, personId: enrolment.personId, value: credit.value })
    .from(credit).innerJoin(enrolment, and(eq(credit.organizationId, enrolment.organizationId), eq(credit.enrolmentId, enrolment.id)))
    .where(and(eq(credit.organizationId, ctx.organization.id), eq(credit.periodFrom, input.period.from), eq(credit.periodTo, input.period.to),
      eq(enrolment.legalEntityId, input.legalEntityId), inArray(enrolment.relationshipId, [...input.relationshipIds]))).orderBy(credit.id);
}
