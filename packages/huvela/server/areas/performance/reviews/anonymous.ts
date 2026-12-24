import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { raterGroupResults, redactText } from '../../../kernel/questionnaire';
import { PERFORMANCE_MODERATE } from '../feedback';
import { notFound, refuse, requirePermission, reviewKind } from '../templates/common';
import { ANONYMOUS_RELATIONS } from '../templates/domain/definition';
import { lockReview } from './access';
import type { ReviewContext } from './context';
import { anonymousFormOf } from './raters';

export async function anonymousInput(ctx: OperationContext, context: ReviewContext) {
  if (!['concluding', 'calibrating', 'ready', 'released'].includes(context.review.state)) return null;
  if (!context.anonymousForm) return null;
  const { cut, groups, texts, minGroupSize } = await raterGroupResults(ctx, {
    collectionId: context.anonymousForm.collectionId, relations: ANONYMOUS_RELATIONS,
  });
  return { cut, groups, texts, minGroupSize };
}

export const redactComment = defineCommand('performance.redactComment', async (ctx, input: { reviewId: Id; handle: string; reason: string }) => {
  requirePermission(ctx, PERFORMANCE_MODERATE);
  const row = await lockReview(ctx, input.reviewId);
  if (await linkedPersonOf(ctx) === row.reviewingManagerPersonId && row.reviewingManagerPersonId !== null) throw notFound('performance_review');
  await authorize(ctx, { capability: PERFORMANCE_MODERATE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['performance'] });
  if (!['concluding', 'calibrating', 'ready', 'released'].includes(row.state)) throw refuse('domain_rule_violated', 'results_after_close');
  const form = await anonymousFormOf(ctx, row.id);
  if (!form) throw notFound('performance_review');
  if (!Id.is(input.handle)) throw refuse('invalid_input', 'invalid_comment_handle', ['handle']);
  await redactText(ctx, { collectionId: form.collectionId, handle: input.handle, reason: input.reason });
  await recordAuditEvent(ctx, { action: 'performance.comment.redacted', subject: { kind: reviewKind, id: row.id }, reason: input.reason.trim() });
  return { reviewId: row.id };
});
