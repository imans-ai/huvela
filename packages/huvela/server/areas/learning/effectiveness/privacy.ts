import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { learningFollowup as f } from './schema';

export const effectsActivity = 'learning.effectiveness';
export const privacy = [{
  activity: effectsActivity, purposeKey: 'huvela.learningEffectiveness.title', dataClasses: ['development'],
  tables: [f], legalBasis: 'legitimate_interest', retention: 'labour.records',
  async export(ctx, personId) {
    return ctx.tx.select().from(f).where(and(eq(f.organizationId, ctx.organization.id), eq(f.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
