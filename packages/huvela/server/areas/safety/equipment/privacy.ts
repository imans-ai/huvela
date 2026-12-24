/**
 * Processing Registry declarations of operation group `equipment` of the `safety` area. Spread into
 * the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { tenant } from '../exposure/store';
import { safetyInstructionReceipt, safetyPpeChargeReferral, safetyPpeDispute, safetyPpeIssue, safetyPpeReturn, safetyPpeSizeProfile } from './schema';

export const privacy = [{
  activity: 'safety.equipment_card', purposeKey: 'huvela.safety.ppe.card', dataClasses: ['employment'],
  legalBasis: 'legal_obligation', retention: 'occupational_health.exposure',
  tables: [safetyPpeIssue, safetyPpeReturn, safetyPpeDispute, safetyPpeChargeReferral, safetyPpeSizeProfile, safetyInstructionReceipt],
  async export(ctx: OperationContext, personId: Id) {
    const issues = safetyPpeIssue;
    const about = and(tenant(ctx, issues), eq(issues.personId, personId));
    return {
      issues: await ctx.tx.select().from(issues).where(about),
      returns: await ctx.tx.select({ record: safetyPpeReturn }).from(safetyPpeReturn).innerJoin(issues, and(eq(issues.id, safetyPpeReturn.issueId), eq(issues.organizationId, safetyPpeReturn.organizationId))).where(about),
      disputes: await ctx.tx.select({ record: safetyPpeDispute }).from(safetyPpeDispute).innerJoin(issues, and(eq(issues.id, safetyPpeDispute.issueId), eq(issues.organizationId, safetyPpeDispute.organizationId))).where(about),
      referrals: await ctx.tx.select({ record: safetyPpeChargeReferral }).from(safetyPpeChargeReferral).innerJoin(issues, and(eq(issues.id, safetyPpeChargeReferral.issueId), eq(issues.organizationId, safetyPpeChargeReferral.organizationId))).where(about),
      sizes: await ctx.tx.select().from(safetyPpeSizeProfile).where(and(tenant(ctx, safetyPpeSizeProfile), eq(safetyPpeSizeProfile.personId, personId))),
      instructionReceipts: await ctx.tx.select().from(safetyInstructionReceipt).where(and(tenant(ctx, safetyInstructionReceipt), eq(safetyInstructionReceipt.personId, personId))),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
