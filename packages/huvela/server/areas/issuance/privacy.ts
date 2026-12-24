/**
 * The personal data the `issuance` area holds, as Processing Registry declarations. Read by the
 * composition root.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { issuanceLine, issuanceSitting } from './schema';

export const privacy = [{
  activity: 'issuance.handover', purposeKey: 'huvela.issuance.nav.group', dataClasses: ['employment'], legalBasis: 'legal_obligation',
  // An envelope can outlive any one line. Never propose disposal independently of its owners.
  retention: 'labour.records', tables: [issuanceSitting, issuanceLine],
  async export(ctx: OperationContext, personId: Id) {
    const about = and(eq(issuanceSitting.organizationId, ctx.organization.id), eq(issuanceSitting.personId, personId));
    return {
      sittings: await ctx.tx.select().from(issuanceSitting).where(about),
      lines: await ctx.tx.select({ line: issuanceLine }).from(issuanceLine).innerJoin(issuanceSitting, and(eq(issuanceSitting.organizationId, issuanceLine.organizationId), eq(issuanceSitting.id, issuanceLine.issuanceId))).where(about),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
