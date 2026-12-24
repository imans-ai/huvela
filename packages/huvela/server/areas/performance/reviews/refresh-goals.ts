import { and, eq, isNotNull } from 'drizzle-orm';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { today } from '../../../kernel/time';
import { performanceReview } from '../cycles/schema';
import { PERFORMANCE_MANAGE, refuse, requirePermission } from '../templates/common';
import { isRated } from '../templates/domain/definition';
import { authorizeHr, lockReview, readReview } from './access';
import { reviewContext } from './context';
import { captureGoals, storeGoalSnapshot } from './goal-snapshot';
import { openIdentifiedForms } from './opening';
import { performanceConclusion, performanceReviewRater } from './schema';

/** HR can replace the frozen evidence before the first Conclusion and before any goal form starts. */
export const refreshGoalsSnapshot = defineCommand('performance.refreshGoalsSnapshot', async (ctx, { reviewId }: { reviewId: Id }) => {
  requirePermission(ctx, PERFORMANCE_MANAGE);
  await readReview(ctx, reviewId);
  const row = await lockReview(ctx, reviewId);
  await authorizeHr(ctx, row);
  ctx.expectVersion(row.version);
  if (row.state !== 'collecting' && row.state !== 'concluding') throw refuse('domain_rule_violated', 'goals_refresh_closed');
  const [conclusion] = await ctx.tx.select({ id: performanceConclusion.id }).from(performanceConclusion)
    .where(and(eq(performanceConclusion.organizationId, ctx.organization.id), eq(performanceConclusion.reviewId, reviewId))).limit(1);
  if (conclusion) throw refuse('domain_rule_violated', 'goals_refresh_closed');
  const context = await reviewContext(ctx, row);
  const section = context.definition.sections.find(candidate => candidate.instrument === 'goals');
  if (!section) throw refuse('domain_rule_violated', 'goals_section_missing');
  if (isRated(section)) {
    const raters = await ctx.tx.select().from(performanceReviewRater).where(and(
      eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.reviewId, reviewId), isNotNull(performanceReviewRater.formId),
    )).for('update');
    if (raters.some(rater => context.forms[rater.relation]?.sections.some(entry => entry.id === section.id)
      && (rater.submittedCount > 0 || rater.state === 'in_progress'))) throw refuse('domain_rule_violated', 'goals_form_started');
    if (row.state !== 'collecting' || today(ctx.clock, context.cycle.timeZone) > context.cycle.schedule.answeringCutoff) {
      throw refuse('domain_rule_violated', 'goals_refresh_closed');
    }
  }
  const snapshot = await captureGoals(ctx, { cycleId: row.cycleId, relationshipId: row.relationshipId, definition: context.definition });
  if (!snapshot) throw refuse('domain_rule_violated', 'goals_section_missing');
  if (isRated(section)) await openIdentifiedForms(ctx, row.id, {
    cycleId: row.cycleId, definition: context.definition, templateName: context.templateName, personId: row.personId, profile: row.profile,
    manager: row.reviewingManagerPersonId && row.reviewingManagerRelationshipId
      ? { personId: row.reviewingManagerPersonId, relationshipId: row.reviewingManagerRelationshipId }
      : null,
  }, snapshot, true);
  await storeGoalSnapshot(ctx, row, snapshot, true);
  const version = row.version + 1;
  await ctx.tx.update(performanceReview).set({ version, updatedAt: ctx.clock.now() }).where(eq(performanceReview.id, row.id));
  return { reviewId, version };
});
