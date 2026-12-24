import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { learningPathEnrolment as e } from './schema';

export const pathsActivity = 'learning.paths';
export const privacy = [{
  activity: pathsActivity, purposeKey: 'huvela.learningPaths.title', dataClasses: ['development'],
  tables: [e], legalBasis: 'contract', retention: 'labour.records',
  async export(ctx, personId) {
    return ctx.tx.select().from(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.personId, personId)));
  },
  async erase(ctx, personId, { legalEntityId }) {
    await ctx.tx.delete(e).where(and(eq(e.organizationId, ctx.organization.id), eq(e.personId, personId), eq(e.legalEntityId, legalEntityId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
