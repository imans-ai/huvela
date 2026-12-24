/**
 * Processing Registry declarations of operation group `compliance` of the `learning` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { learningExemption } from './schema';

export const privacy = [{
  activity: 'learning.certification_exemptions', purposeKey: 'huvela.learning.nav.compliance', dataClasses: ['development'],
  tables: [learningExemption], legalBasis: 'legal_obligation', retention: 'labour.records',
  export: async (ctx, personId) => ctx.tx.select().from(learningExemption).where(and(eq(learningExemption.organizationId, ctx.organization.id), eq(learningExemption.personId, personId))),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
