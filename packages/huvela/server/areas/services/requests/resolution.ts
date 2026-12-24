import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { isActive, reopenCutoff } from './clocks';
import { auditSubject, postMessage, updateRequest, writeEvent } from './common';
import { messageBody } from './domain/lifecycle';
import { refuse } from './errors';
import { requestReopened } from './events';
import { reached } from './handling';
import { requestKind } from './kinds';
import { refreshLevels, requestEventData } from './level-work';
import { PRIORITIES, RATING_VALUES, type RequestRow, servicesRating } from './schema';

export type RatingValue = (typeof RATING_VALUES)[number];
export type RequestPriority = (typeof PRIORITIES)[number];

export async function ratingOf(ctx: OperationContext, row: RequestRow) {
  const [rating] = await ctx.tx.select({ value: servicesRating.value, comment: servicesRating.comment }).from(servicesRating)
    .where(and(eq(servicesRating.organizationId, ctx.organization.id), eq(servicesRating.requestId, row.id), eq(servicesRating.cycle, row.reopenCount)));
  return rating ?? null;
}

export async function reopenRequest(ctx: Parameters<typeof updateRequest>[0], row: RequestRow, reason: string) {
  const cutoff = row.state === 'resolved' ? await reopenCutoff(ctx, row) : null;
  if (!cutoff || ctx.clock.now() >= cutoff) throw refuse('domain_rule_violated', 'reopen_window_closed');
  const checked = messageBody(reason);
  if ('problem' in checked) throw refuse('invalid_input', checked.problem, ['reason']);
  const { message } = await postMessage(ctx, row, { kind: 'reply', authorKind: 'requester', authorPersonId: row.requesterPersonId, body: checked.body });
  const updated = await updateRequest(ctx, row, { state: 'open', resolvedAt: null, reopenUntil: null, resolutionCode: null,
    newMessage: true, reopenCount: row.reopenCount + 1,
  }, { action: 'services.request.reopened', fields: ['state', 'resolvedAt', 'resolutionCode', 'reopenUntil', 'reopenCount'], messageId: message.id });
  await writeEvent(ctx, { requestId: row.id, kind: 'reopened', actorPersonId: row.requesterPersonId, fromState: 'resolved', toState: 'open', messageId: message.id });
  await publish(ctx, requestReopened, { subject: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId, data: await requestEventData(ctx, row) });
  return refreshLevels(ctx, updated);
}

export const reopen = defineCommand('services.reopen', async (ctx, input: { id: Id; reason: string }) => {
  const { row } = await reached(ctx, input.id, 'requester');
  const { id, state, version } = await reopenRequest(ctx, row, input.reason);
  return { id, state, version };
});

export const rate = defineCommand('services.rate', async (ctx, input: { id: Id; value: RatingValue; comment?: string | null }) => {
  const { row } = await reached(ctx, input.id, 'requester');
  return writeRating(ctx, row, input);
});

export async function writeRating(ctx: Parameters<typeof updateRequest>[0], row: RequestRow, input: { value: RatingValue; comment?: string | null }) {
  const cutoff = row.state === 'resolved' ? await reopenCutoff(ctx, row) : null;
  if (!cutoff || ctx.clock.now() >= cutoff) throw refuse('domain_rule_violated', 'reopen_window_closed');
  if (!RATING_VALUES.includes(input.value)) throw refuse('invalid_input', 'unknown_rating', ['value']);
  if (input.comment != null && (typeof input.comment !== 'string' || [...input.comment.trim()].length > 500)) {
    throw refuse('invalid_input', 'rating_comment_length', ['comment']);
  }
  if (await ratingOf(ctx, row)) throw refuse('domain_rule_violated', 'already_rated');
  const [rating] = await ctx.tx.insert(servicesRating).values({ organizationId: ctx.organization.id, requestId: row.id,
    cycle: row.reopenCount, value: input.value, comment: input.comment?.trim() || null,
  }).returning();
  const { id, state, version } = await refreshLevels(ctx, await updateRequest(ctx, row, {}, { action: 'services.request.rated', fields: ['updatedAt'] }));
  await recordAuditEvent(ctx, { action: 'services.rating.recorded', subject: auditSubject(row), changes: [
    { table: servicesRating, id: rating!.id, fields: [servicesRating.requestId, servicesRating.cycle] },
  ] });
  return { id, state, version };
}

export const setPriority = defineCommand('services.setPriority', async (ctx, input: { id: Id; priority: RequestPriority; reason: string }) => {
  const { row, actor } = await reached(ctx, input.id, 'desk');
  if (!isActive(row)) throw refuse('domain_rule_violated', 'not_in_this_state', null, { state: row.state });
  if (!PRIORITIES.includes(input.priority)) throw refuse('invalid_input', 'unknown_priority', ['priority']);
  const checked = messageBody(input.reason);
  if ('problem' in checked) throw refuse('invalid_input', checked.problem, ['reason']);
  if ([...checked.body].length > 500) throw refuse('invalid_input', 'reason_too_long', ['reason']);
  const updated = await updateRequest(ctx, row, { priority: input.priority }, { action: 'services.request.priority_changed', fields: ['priority'], reason: checked.body });
  await writeEvent(ctx, { requestId: row.id, kind: 'priority_changed', actorPersonId: actor, fromState: row.state, toState: row.state, detail: { priority: input.priority } });
  const { id, state, version } = await refreshLevels(ctx, updated);
  return { id, state, version };
});
