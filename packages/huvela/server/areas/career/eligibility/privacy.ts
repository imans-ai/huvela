/**
 * Processing Registry declarations of operation group `eligibility` of the `career` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { careerEligibilityException as e } from './schema';

export const privacy = [{
  activity: 'career.eligibility', purposeKey: 'huvela.career_eligibility.exception', dataClasses: ['development'], tables: [e],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
  export: (ctx, personId) => ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.personId, personId))),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
