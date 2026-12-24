/**
 * The Processing Registry handlers of the reviews activity: the data-subject export of a Person's
 * reviews (every result version with its Computed Value and Explanation, the Conclusions, the
 * acknowledgement and reply) and the erasure the disposal path runs for one Legal Entity's record.
 * Internal to the area.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { performanceCycle, performanceReview } from '../cycles/schema';
import { performanceConclusion, performanceResultContest, performanceResultUse, performanceResultVersion, performanceReviewForm, performanceReviewGoalSnapshot, performanceReviewRater } from './schema';

/** What Huvela holds about a Person's own reviews. */
export async function exportReviews(ctx: OperationContext, personId: Id): Promise<unknown> {
  const organizationId = ctx.organization.id;
  const reviews = await ctx.tx.select({ review: performanceReview, cycleName: performanceCycle.name }).from(performanceReview)
    .innerJoin(performanceCycle, and(eq(performanceCycle.organizationId, performanceReview.organizationId), eq(performanceCycle.id, performanceReview.cycleId)))
    .where(and(eq(performanceReview.organizationId, organizationId), eq(performanceReview.personId, personId)));
  const ids = reviews.map(entry => entry.review.id);
  if (ids.length === 0) return { reviews: [] };
  const goals = await ctx.tx.select().from(performanceReviewGoalSnapshot)
    .where(and(eq(performanceReviewGoalSnapshot.organizationId, organizationId), inArray(performanceReviewGoalSnapshot.reviewId, ids)));
  const conclusions = await ctx.tx.select().from(performanceConclusion)
    .where(and(eq(performanceConclusion.organizationId, organizationId), inArray(performanceConclusion.reviewId, ids)));
  const results = await ctx.tx.select().from(performanceResultVersion)
    .where(and(eq(performanceResultVersion.organizationId, organizationId), inArray(performanceResultVersion.reviewId, ids)));
  const contests = await ctx.tx.select().from(performanceResultContest)
    .where(and(eq(performanceResultContest.organizationId, organizationId), inArray(performanceResultContest.reviewId, ids)));
  const uses = results.length
    ? await ctx.tx.select().from(performanceResultUse)
        .where(and(eq(performanceResultUse.organizationId, organizationId), inArray(performanceResultUse.resultVersionId, results.map(row => row.id))))
    : [];
  return {
    reviews: reviews.map(({ review, cycleName }) => ({
      cycle: cycleName,
      relationshipId: review.relationshipId,
      state: review.state,
      ratingOutcome: review.ratingOutcome,
      acknowledgement: review.acknowledgement,
      reply: review.acknowledgementReply,
      conversationHeldOn: review.conversationHeldOn,
      goals: goals.filter(row => row.reviewId === review.id).map(({ takenAt, snapshot }) => ({ takenAt, snapshot })),
      contests: contests.filter(row => row.reviewId === review.id).map(row => ({ ground: row.ground, text: row.text, state: row.state, reasoning: row.reasoning, files: row.files, openedAt: row.openedAt, decidedAt: row.decidedAt })),
      conclusions: conclusions.filter(row => row.reviewId === review.id).map(row => ({
        revision: row.revision, summary: row.summary, decided: row.decidedCode, justification: row.justification, suggested: row.suggestedCode, computedValue: row.computedValue,
      })),
      results: results.filter(row => row.reviewId === review.id).map(row => ({
        number: row.number, computedValue: row.computedValue, suggested: row.suggestedCode, final: row.finalCode, outcome: row.ratingOutcome, explanation: row.explanation, content: row.content,
        amendmentReason: row.amendmentReason,
        uses: uses.filter(use => use.resultVersionId === row.id).map(use => ({ consumer: use.consumer, purpose: use.purpose, reference: { kind: use.referenceKind, id: use.referenceId }, recordedAt: use.recordedAt })),
      })),
    })),
  };
}

/** Deletes a Person's reviews under one Legal Entity, with their raters, Conclusions and result versions (the disposal path). */
export async function eraseReviews(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const organizationId = ctx.organization.id;
  const ids = (await ctx.tx.select({ id: performanceReview.id }).from(performanceReview)
    .where(and(eq(performanceReview.organizationId, organizationId), eq(performanceReview.personId, personId), eq(performanceReview.legalEntityId, scope.legalEntityId))))
    .map(row => row.id);
  if (ids.length === 0) return;
  const versions = ctx.tx.select({ id: performanceResultVersion.id }).from(performanceResultVersion)
    .where(and(eq(performanceResultVersion.organizationId, organizationId), inArray(performanceResultVersion.reviewId, ids)));
  await ctx.tx.delete(performanceResultUse).where(and(eq(performanceResultUse.organizationId, organizationId), inArray(performanceResultUse.resultVersionId, versions)));
  await ctx.tx.delete(performanceResultContest).where(and(eq(performanceResultContest.organizationId, organizationId), inArray(performanceResultContest.reviewId, ids)));
  await ctx.tx.delete(performanceResultVersion).where(and(eq(performanceResultVersion.organizationId, organizationId), inArray(performanceResultVersion.reviewId, ids)));
  await ctx.tx.delete(performanceConclusion).where(and(eq(performanceConclusion.organizationId, organizationId), inArray(performanceConclusion.reviewId, ids)));
  await ctx.tx.delete(performanceReviewRater).where(and(eq(performanceReviewRater.organizationId, organizationId), inArray(performanceReviewRater.reviewId, ids)));
  await ctx.tx.delete(performanceReviewForm).where(and(eq(performanceReviewForm.organizationId, organizationId), inArray(performanceReviewForm.reviewId, ids)));
  await ctx.tx.delete(performanceReviewGoalSnapshot).where(and(eq(performanceReviewGoalSnapshot.organizationId, organizationId), inArray(performanceReviewGoalSnapshot.reviewId, ids)));
  await ctx.tx.delete(performanceReview).where(and(eq(performanceReview.organizationId, organizationId), inArray(performanceReview.id, ids)));
}
