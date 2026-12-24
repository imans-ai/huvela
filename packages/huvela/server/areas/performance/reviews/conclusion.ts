/**
 * The Conclusion (ADR 0102): once a review's input is closed, the Reviewing Manager reads the
 * consolidated input with the suggestion and writes the summary and the Decided Rating. Nothing is
 * preselected; a justification is required when the decision differs from the suggestion or there
 * is none. A development-only template takes a summary and no rating.
 *
 * With `conclusionApproval` on the template, the Conclusion goes to the Request Type
 * `performance.conclusion` (the line manager of the Reviewing Manager decides; the requester and
 * the reviewee never do): approved, the review is `ready`; returned or rejected, the Reviewing
 * Manager writes a new revision. Without it the review is `ready` at once, or `calibrating` when the
 * template requires calibration.
 */
import { and, count, eq } from 'drizzle-orm';
import { type Resolution, caseTrail, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { today } from '../../../kernel/time';
import { findCycle, reviewCycle } from '../cycles/cycles';
import { type ConclusionState, type RatingOutcome, type ReviewState, performanceReview } from '../cycles/schema';
import { PERFORMANCE_PARTICIPATE, refuse, requirePermission, reviewKind } from '../templates/common';
import { findTemplateVersion } from '../templates/templates';
import { potentialScaleOf } from '../templates/talent';
import { authorizeReviewingManager, lockReview, readReview } from './access';
import { raterOf, relationAnswers, reviewContext } from './context';
import { scoringInputOf } from './domain/result';
import { anonymousInput } from './anonymous';
import { classify, computeResult, sectionLabel } from './domain/score';
import { performanceConclusion } from './schema';

export const CONCLUSION_REQUEST_TYPE = 'performance.conclusion';

const MAX_TEXT = 5000;

/** The Request Type of a Conclusion's second-level approval. */
export const conclusionRequestType = defineRequestType({
  key: CONCLUSION_REQUEST_TYPE,
  labelKey: 'huvela.performance.request_types.conclusion',
  subjectKind: 'performance_review',
  facts: { legal_entity: 'legal_entity', reviewing_manager: 'relationship', alternate_manager: 'boolean' },
  defaultRoute: {
    stages: [{
      key: 'second_level',
      label: 'huvela.performance.stages.second_level',
      conditions: [{ fact: 'alternate_manager', operator: 'ne', value: true }],
      approvers: [{ kind: 'line_manager', level: 2 }],
      quorum: { kind: 'any' },
      due: { amount: 5, unit: 'business_days' },
      reminders: [3],
    }, {
      key: 'reviewing_manager_superior',
      label: 'huvela.performance.stages.second_level',
      conditions: [{ fact: 'alternate_manager', operator: 'eq', value: true }],
      approvers: [{ kind: 'line_manager_of_fact', fact: 'reviewing_manager', level: 1 }],
      quorum: { kind: 'any' },
      due: { amount: 5, unit: 'business_days' },
      reminders: [3],
    }],
    fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
  },
  link: subject => `/huvela/team/performance/reviews/${subject.id}`,
  onResolved: applyConclusionDecision,
});

/** The decision on a Conclusion's approval, inside the deciding transaction. */
export async function applyConclusionDecision(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const review = await lockReview(ctx, resolution.subject.id);
  if (review.conclusionId !== resolution.revision || review.conclusionState !== 'awaiting_approval') return;
  let state: ReviewState = review.state;
  let conclusionState: ConclusionState;
  let conclusionDeciders: Id[] | null = null;
  if (resolution.state === 'approved') {
    const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
    const template = await findTemplateVersion(ctx, cycle.templateVersionId);
    state = template.definition.calibration === 'required' ? 'calibrating' : 'ready';
    conclusionState = 'approved';
    const trail = await caseTrail(ctx, { caseId: resolution.caseId });
    conclusionDeciders = trail.decisions.filter(decision => !decision.superseded && decision.outcome === 'approved')
      .flatMap(decision => [decision.actor.personId, decision.onBehalfOf?.personId].filter((id): id is Id => Boolean(id)));
  }
  else if (resolution.state === 'returned' || resolution.state === 'rejected' || resolution.state === 'withdrawn' || resolution.state === 'expired') {
    conclusionState = 'returned';
  }
  else {
    return;
  }
  await ctx.tx.update(performanceReview)
    .set({ state, conclusionState, conclusionDeciders, updatedAt: ctx.clock.now(), version: review.version + 1 })
    .where(eq(performanceReview.id, review.id));
  await recordAuditEvent(ctx, {
    action: conclusionState === 'approved' ? 'performance.conclusion.approved' : 'performance.conclusion.returned',
    subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    changes: [{ table: performanceReview, id: review.id, fields: [{ column: performanceReview.conclusionState, from: review.conclusionState, to: conclusionState }] }],
  });
}

export interface SubmitConclusionInput {
  readonly reviewId: Id;
  readonly summary: string;
  /** A label code of the template's Rating Scale; `null` for a development-only template. */
  readonly decidedRating?: string | null;
  /** Required when the Decided Rating differs from the suggestion, or there is no suggestion. */
  readonly justification?: string | null;
  readonly potential?: { readonly rating: string; readonly answers: Record<string, number>; readonly justification: string };
  readonly id?: Id;
}

export interface ConclusionResult {
  readonly reviewId: Id;
  readonly conclusionId: Id;
  readonly revision: number;
  readonly state: ReviewState;
  readonly conclusionState: ConclusionState;
  readonly ratingOutcome: RatingOutcome;
}

function textOf(value: unknown, field: string, options: { required: boolean }): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length === 0) {
    if (options.required) throw refuse('invalid_input', `${field}_required`, [field]);
    return null;
  }
  if (text.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', [field]);
  return text;
}

/** The Reviewing Manager's Conclusion of a review whose input has closed (send the review's version last read). */
export const submitConclusion = defineCommand('performance.submitConclusion', async (ctx, input: SubmitConclusionInput): Promise<ConclusionResult> => {
  requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const reached = await readReview(ctx, input.reviewId);
  if (reached.role !== 'reviewing_manager' || reached.actorPersonId === null) throw refuse('no_access', 'not_reviewing_manager');
  const review = await lockReview(ctx, input.reviewId);
  ctx.expectVersion(review.version);
  if (review.state !== 'concluding') throw refuse('domain_rule_violated', 'review_not_concluding');
  if (review.conclusionState === 'awaiting_approval') throw refuse('domain_rule_violated', 'conclusion_awaiting_approval');
  await authorizeReviewingManager(ctx, review);
  const context = await reviewContext(ctx, review);
  const section = context.definition.sections.find(section => section.instrument === 'potential');
  let potential: typeof performanceConclusion.$inferInsert['potential'] = null;
  if (section && context.definition.potentialScaleId) {
    const { labels } = await potentialScaleOf(ctx, context.definition.potentialScaleId);
    const entry = input.potential;
    if (!entry || !entry.answers || !labels.some(label => label.code === entry.rating)
      || Object.keys(entry.answers).length !== section.items.length || section.items.some((item) => {
      const value = entry.answers[item.id];
      return value === undefined || !Number.isInteger(value) || value < 1 || value > labels.length;
    })) throw refuse('invalid_input', 'potential_invalid', ['potential']);
    potential = { rating: entry.rating, answers: entry.answers, justification: textOf(entry.justification, 'justification', { required: true })! };
  }
  else if (input.potential !== undefined) throw refuse('invalid_input', 'potential_invalid', ['potential']);
  if (raterOf(context, 'manager')?.state !== 'submitted') throw refuse('domain_rule_violated', 'manager_answer_missing');
  const summary = textOf(input.summary, 'summary', { required: true })!;
  const answers = await relationAnswers(ctx, context, PERFORMANCE_PARTICIPATE);
  const result = computeResult(scoringInputOf({ definition: context.definition, forms: context.forms, goals: context.goals?.snapshot, answers, anonymous: await anonymousInput(ctx, context) }));
  const suggested = context.scale ? classify(result.value, context.scale.labels) : null;
  let decided: string | null = null;
  let justification: string | null = null;
  let ratingOutcome: RatingOutcome = 'not_applicable';
  if (context.developmentOnly) {
    if (input.decidedRating) throw refuse('invalid_input', 'rating_not_taken', ['decidedRating']);
    justification = textOf(input.justification, 'justification', { required: false });
  }
  else {
    decided = typeof input.decidedRating === 'string' ? input.decidedRating : null;
    if (!decided || !context.scale?.labels.some(label => label.code === decided)) throw refuse('invalid_input', 'rating_required', ['decidedRating']);
    justification = textOf(input.justification, 'justification', { required: suggested?.code !== decided });
    ratingOutcome = 'rated';
  }
  const [{ value: previous } = { value: 0 }] = await ctx.tx.select({ value: count() }).from(performanceConclusion)
    .where(and(eq(performanceConclusion.organizationId, ctx.organization.id), eq(performanceConclusion.reviewId, review.id)));
  const revision = Number(previous) + 1;
  const conclusionId = input.id ?? newId();
  let approvalCaseId: Id | null = null;
  let conclusionState: ConclusionState = 'approved';
  let state: ReviewState = context.definition.calibration === 'required' ? 'calibrating' : 'ready';
  if (context.definition.conclusionApproval) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: review.relationshipId, on: today(ctx.clock, context.cycle.timeZone) });
    const opened = await openCase(ctx, {
      requestType: CONCLUSION_REQUEST_TYPE,
      subject: { kind: reviewKind, id: review.id, personId: review.personId, relationshipId: review.relationshipId, legalEntityId: review.legalEntityId },
      revision: conclusionId,
      facts: { legal_entity: review.legalEntityId, reviewing_manager: review.reviewingManagerRelationshipId, alternate_manager: manager.relationshipId !== review.reviewingManagerRelationshipId },
    });
    if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'approval_not_coverable');
    approvalCaseId = opened.caseId;
    conclusionState = 'awaiting_approval';
    state = 'concluding';
  }
  await ctx.tx.insert(performanceConclusion).values({
    id: conclusionId,
    organizationId: ctx.organization.id,
    reviewId: review.id,
    revision,
    summary,
    decidedCode: decided,
    justification,
    suggestedCode: suggested?.code ?? null,
    computedValue: result.value,
    sectionRatings: context.scale ? Object.fromEntries(result.sections.map(section => [section.id, sectionLabel(section.value, context.scale!.labels)?.code ?? null])) : null,
    potential,
    authorPersonId: reached.actorPersonId,
    approvalCaseId,
    submittedAt: ctx.clock.now(),
  });
  const [updated] = await ctx.tx.update(performanceReview)
    .set({ state, conclusionId, conclusionState, conclusionDeciders: null, ratingOutcome, updatedAt: ctx.clock.now(), version: review.version + 1 })
    .where(eq(performanceReview.id, review.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.conclusion.submitted',
    subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    changes: [
      { table: performanceConclusion, id: conclusionId, fields: [{ column: performanceConclusion.revision, to: revision }, performanceConclusion.decidedCode, performanceConclusion.summary, performanceConclusion.potential, performanceConclusion.sectionRatings] },
      { table: performanceReview, id: review.id, fields: [{ column: performanceReview.state, from: review.state, to: state }] },
    ],
  });
  return { reviewId: review.id, conclusionId, revision, state: updated!.state, conclusionState, ratingOutcome };
});
