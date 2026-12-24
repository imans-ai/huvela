import { and, eq, getTableColumns } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { safetyAssignment, safetyAssignmentSlot, safetyEstablishmentProfile, safetyExclusion, safetyGroupRevision, safetyReview } from './schema';
import { tenant } from './store';

export const privacy = [{
  activity: 'safety.exposure_register', purposeKey: 'huvela.safety.register.exposure_register',
  dataClasses: ['employment', 'directory'], legalBasis: 'legal_obligation', retention: 'occupational_health.exposure',
  tables: [safetyAssignment, safetyAssignmentSlot, safetyEstablishmentProfile, safetyExclusion, safetyGroupRevision, safetyReview],
  async export(ctx: OperationContext, personId: Id) {
    const s = safetyAssignmentSlot;
    const a = safetyAssignment;
    return {
      assignments: await ctx.tx.select({ ...getTableColumns(a), groupId: s.groupId }).from(s)
        .innerJoin(a, and(eq(a.organizationId, s.organizationId), eq(a.subjectId, s.id))).where(and(tenant(ctx, s), eq(s.personId, personId))),
      reviews: await ctx.tx.select().from(safetyReview).where(and(tenant(ctx, safetyReview), eq(safetyReview.personId, personId))),
      exclusions: await ctx.tx.select().from(safetyExclusion).where(and(tenant(ctx, safetyExclusion), eq(safetyExclusion.personId, personId))),
    };
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
