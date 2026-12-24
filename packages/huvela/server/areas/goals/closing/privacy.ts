import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { goalsGoal } from '../plans/schema';
import { goalsResult } from './schema';

async function exportPersonResults(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select({ owner: goalsGoal.ownerPersonId, goalId: goalsGoal.id, result: goalsResult }).from(goalsResult)
    .innerJoin(goalsGoal, and(eq(goalsGoal.organizationId, goalsResult.organizationId), eq(goalsGoal.id, goalsResult.goalId)))
    .where(eq(goalsResult.organizationId, ctx.organization.id));
  return rows.flatMap<unknown>(({ owner, goalId, result }) => {
    if (owner === personId) return [{ goalId, version: result.number, sealed: result.sealed, evidence: result.evidence }];
    const { self, review, response } = result.evidence.assessment;
    const written = { self: self?.personId === personId ? self : null, review: review?.personId === personId ? review : null, response: response?.personId === personId ? response : null };
    return written.self || written.review || written.response
      ? [{ goalId, version: result.number, sealed: result.sealed, assessment: written }]
      : [];
  });
}

// Suggested basis pending specialist validation; the pack does not
// yet carry the separate narrative retention default. Sealed decision evidence is immutable.
export const privacy = [{
  activity: 'goals.goal_results',
  purposeKey: 'huvela.goals.privacy.goal_results',
  dataClasses: ['performance'],
  tables: [goalsResult],
  legalBasis: 'legitimate_interest',
  retention: 'labour.records',
  export: exportPersonResults,
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
