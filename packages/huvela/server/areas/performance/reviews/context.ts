/**
 * Everything a review's commands and reads compute from: its cycle, the pinned template version and
 * Rating Scale, its raters and forms, and (for a reader the access module lets through) the
 * effective answers of each Relation. Internal to the group.
 */
import type { OperationContext } from '../../../kernel/http';
import type { PermissionCode } from '@imans/app-kit';
import { findCycle, reviewCycle } from '../cycles/cycles';
import type { performanceReview } from '../cycles/schema';
import { type RatingScaleView, findTemplateVersion, ratingScaleOf } from '../templates/templates';
import { type FormView, type Relation, type TemplateDefinition, hasOverall, isAnonymousRelation } from '../templates/domain/definition';
import { answersOf, findForm, ratersOf } from './forms';
import type { RelationAnswers } from './domain/result';
import type { performanceReviewRater } from './schema';
import { anonymousFormOf } from './raters';
import { goalSnapshotOf } from './goal-snapshot';

type ReviewRow = typeof performanceReview.$inferSelect;
type RaterRow = typeof performanceReviewRater.$inferSelect;

export interface ReviewContext {
  readonly review: ReviewRow;
  readonly cycle: Awaited<ReturnType<typeof findCycle>>;
  readonly definition: TemplateDefinition;
  readonly templateName: Readonly<Record<string, string>>;
  readonly templateVersionNumber: number;
  readonly developmentOnly: boolean;
  readonly scale: RatingScaleView | null;
  readonly raters: readonly RaterRow[];
  readonly forms: Readonly<Partial<Record<Relation, FormView>>>;
  readonly anonymousForm: Awaited<ReturnType<typeof anonymousFormOf>>;
  readonly goals: Awaited<ReturnType<typeof goalSnapshotOf>>;
}

export async function reviewContext(ctx: OperationContext, review: ReviewRow): Promise<ReviewContext> {
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  const version = await findTemplateVersion(ctx, cycle.templateVersionId);
  const raters = await ratersOf(ctx, review.id);
  const forms: Partial<Record<Relation, FormView>> = {};
  for (const rater of raters) {
    if (!isAnonymousRelation(rater.relation) && rater.formId && !forms[rater.relation]) forms[rater.relation] = (await findForm(ctx, rater.formId)).form;
  }
  const anonymousForm = await anonymousFormOf(ctx, review.id);
  if (anonymousForm) for (const relation of version.definition.relations.filter(isAnonymousRelation)) {
    forms[relation] = { ...anonymousForm.form, relation };
  }
  return {
    review,
    cycle,
    definition: version.definition,
    templateName: version.name,
    templateVersionNumber: version.number,
    developmentOnly: !hasOverall(version.definition),
    scale: version.ratingScaleId ? await ratingScaleOf(ctx, version.ratingScaleId) : null,
    raters,
    forms,
    anonymousForm,
    goals: version.definition.sections.some(section => section.instrument === 'goals') ? await goalSnapshotOf(ctx, review.id) : null,
  };
}

export const raterOf = (context: ReviewContext, relation: Relation): RaterRow | null => context.raters.find(rater => rater.relation === relation) ?? null;

/**
 * The effective answers of each Relation, as the scoring and the document read them: `null` for a
 * Relation not available (no user account), absent when it did not answer or the reader may not
 * see it.
 */
export async function relationAnswers(ctx: OperationContext, context: ReviewContext, capability: PermissionCode): Promise<RelationAnswers> {
  const answers: Partial<Record<Relation, Readonly<Record<string, unknown>> | null>> = {};
  for (const relation of ['self', 'manager'] as const) {
    const rater = raterOf(context, relation);
    if (!rater) continue;
    if (rater.state === 'not_available') {
      answers[relation] = null;
      continue;
    }
    if (rater.state !== 'submitted') continue;
    const sent = await answersOf(ctx, context.review, rater, capability);
    if (sent) answers[relation] = sent.answers;
  }
  return answers;
}
