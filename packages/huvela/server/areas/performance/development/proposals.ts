/**
 * "Add to my plan" on a released result: the objectives a review's competency gaps propose, with
 * the result version as their source. A proposal writes nothing: the Person or their manager
 * confirms the objectives they keep with `draftPlan` (when there is no live plan) or
 * `saveObjective`, each naming the source. Levels are read through `competencies.standing` under
 * the viewer's own access, never copied.
 *
 * Internal to the group; the group's `index.ts` exports the operation.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type LocalizedText, standing } from '../../competencies';
import { performanceReview } from '../cycles/schema';
import { review } from '../reviews/reads';
import { performanceResultVersion } from '../reviews/schema';
import { PERFORMANCE_PARTICIPATE, requirePermission } from '../templates/common';
import { managerPersonOf } from './access';
import { notFound, refuse } from './common';
import { gapsOf } from './domain/plans';
import { performanceDevelopmentObjective, performanceDevelopmentPlan } from './schema';

export interface ProposedObjective {
  readonly kind: 'competency';
  readonly competencyId: Id;
  readonly name: LocalizedText;
  readonly targetLevel: number;
  readonly targetLevelName: LocalizedText | null;
  /** The level the review assessed. */
  readonly assessedLevel: number | null;
  readonly sourceResultVersionId: Id;
}

export interface Proposal {
  readonly reviewId: Id;
  readonly personId: Id;
  readonly resultVersionId: Id;
  /** The live plan (active, else draft) the objectives would join; none: confirming drafts one. */
  readonly planId: Id | null;
  readonly objectives: readonly ProposedObjective[];
}

/** The latest result version of a review, if it was released. */
async function latestResultVersion(ctx: OperationContext, reviewId: Id): Promise<Id | null> {
  const [row] = await ctx.tx.select({ id: performanceResultVersion.id }).from(performanceResultVersion)
    .where(and(eq(performanceResultVersion.organizationId, ctx.organization.id), eq(performanceResultVersion.reviewId, reviewId)))
    .orderBy(desc(performanceResultVersion.number))
    .limit(1);
  return row?.id ?? null;
}

/**
 * Proposes objectives from the gaps of a released review: one per competency whose level that
 * review assessed below the expected one, not already an open objective. Offered to the reviewee
 * and to their manager today; nothing is written.
 */
export const proposeFromResult = defineQuery('performance.proposeFromResult', async (ctx, input: { reviewId: Id }): Promise<Proposal> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const view = await review(ctx, { reviewId: input.reviewId });
  const [row] = await ctx.tx.select({ personId: performanceReview.personId, relationshipId: performanceReview.relationshipId }).from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, input.reviewId)));
  if (!row) throw notFound('performance_development_plan');
  const viewer = await linkedPersonOf(ctx);
  const mayPlan = viewer !== null && (viewer === row.personId || await managerPersonOf(ctx, row.relationshipId) === viewer);
  if (!mayPlan) throw refuse('no_access', 'person_or_manager');
  const resultVersionId = view.result ? await latestResultVersion(ctx, input.reviewId) : null;
  if (!resultVersionId) throw refuse('domain_rule_violated', 'result_not_released');

  const p = performanceDevelopmentPlan;
  const o = performanceDevelopmentObjective;
  const live = await ctx.tx.select().from(p)
    .where(and(eq(p.organizationId, ctx.organization.id), eq(p.personId, row.personId), inArray(p.state, ['active', 'draft'])));
  const plan = live.find(item => item.state === 'active') ?? live[0] ?? null;
  const open = plan
    ? new Set((await ctx.tx.select({ competencyId: o.competencyId }).from(o)
        .where(and(eq(o.organizationId, ctx.organization.id), eq(o.planId, plan.id), eq(o.kind, 'competency'), eq(o.state, 'open'))))
        .flatMap(item => (item.competencyId ? [item.competencyId as string] : [])))
    : new Set<string>();

  const current = await standing(ctx, { relationshipId: row.relationshipId });
  const entries = current.entries.map(entry => ({
    competencyId: entry.competencyId as string,
    expectedLevel: entry.expected?.level ?? null,
    gap: entry.gap,
    source: entry.assessed ? { kind: entry.assessed.source.kind, id: entry.assessed.source.id as string } : null,
  }));
  const byId = new Map(current.entries.map(entry => [entry.competencyId as string, entry]));
  const objectives = gapsOf(entries, input.reviewId, open).flatMap((gap) => {
    const entry = byId.get(gap.competencyId);
    if (!entry) return [];
    return [{
      kind: 'competency' as const,
      competencyId: entry.competencyId,
      name: entry.name,
      targetLevel: gap.targetLevel,
      targetLevelName: entry.expected?.levelName ?? null,
      assessedLevel: entry.assessed?.level ?? null,
      sourceResultVersionId: resultVersionId,
    }];
  });
  return { reviewId: input.reviewId, personId: row.personId, resultVersionId, planId: plan?.id ?? null, objectives };
});
