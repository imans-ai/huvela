/**
 * Processing Registry declarations of operation group `transport` of the `benefits` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { benefitsTransportDeclaration as d } from './schema';

export const privacy = [{
  activity: 'benefits.transport_declarations',
  purposeKey: 'huvela.benefits.privacy.transport_declarations',
  dataClasses: ['employment', 'personal_identity', 'payroll_financial'],
  tables: [d],
  legalBasis: 'contract',
  retention: 'benefit_record',
  async export(ctx: OperationContext, personId: Id) {
    return ctx.tx.select({ from: d.from, state: d.state, lines: d.lines, presentialDays: d.presentialDays, staleSince: d.staleSince, acceptanceId: d.acceptanceId })
      .from(d).where(and(eq(d.organizationId, ctx.organization.id), eq(d.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
