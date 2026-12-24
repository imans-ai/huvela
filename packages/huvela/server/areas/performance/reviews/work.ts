import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { closeCollection, raterGroupResults } from '../../../kernel/questionnaire';
import { defineWorkKind, schedule, type DueWork } from '../../../kernel/scheduler';
import { LocalDate, today } from '../../../kernel/time';
import { findCycle, reviewCycle } from '../cycles/cycles';
import { performanceReview } from '../cycles/schema';
import { raterKind, reviewKind } from '../templates/common';
import { ANONYMOUS_RELATIONS, isAnonymousRelation } from '../templates/domain/definition';
import { lockReview } from './access';
import { anonymousFormOf, confirmAtCutoff } from './raters';
import { performanceReviewRater, type RaterState } from './schema';

type Review = typeof performanceReview.$inferSelect;
type Cycle = Awaited<ReturnType<typeof findCycle>>;
export const TERMINAL_RATER_STATES: readonly RaterState[] = ['submitted', 'not_included', 'declined', 'withdrawn', 'not_answered', 'not_available'];

const payload = z.object({ reviewId: Id.schema });
export const cutoff = defineWorkKind('performance.cutoff', payload);
export const nomination = defineWorkKind('performance.nominationCutoff', payload);
const reminderPayload = payload.extend({ on: LocalDate.schema });
export const reminder = defineWorkKind('performance.reminder', reminderPayload);
export const reminderType = defineNotificationType({
  channels: ['in_app'], mandatory: false, sensitivity: 'normal', categoryKey: 'huvela.performance.anonymous.nominations',
  key: 'performance.rater_reminder',
  labelKey: 'huvela.performance.anonymous.reminder_title', titleKey: 'huvela.performance.anonymous.reminder_title',
  bodyKey: 'huvela.performance.anonymous.reminder_body', params: {}, link: () => '/huvela/me/performance',
});

export function nominationDate(cycle: Cycle): LocalDate {
  return LocalDate.addDays(LocalDate.parse(cycle.schedule.answeringDue), -3);
}

export async function scheduleInput(ctx: CommandContext, review: Review, cycle: Cycle): Promise<void> {
  const subject = { kind: reviewKind, id: review.id };
  const on = today(ctx.clock, cycle.timeZone);
  await schedule(ctx, nomination, { subject, key: `nomination:${review.id}`, due: { date: nominationDate(cycle), timeZone: cycle.timeZone }, payload: { reviewId: review.id } });
  const answeringDue = LocalDate.parse(cycle.schedule.answeringDue);
  const answeringCutoff = LocalDate.parse(cycle.schedule.answeringCutoff);
  await schedule(ctx, cutoff, { subject, key: `cutoff:${review.id}`, due: { date: LocalDate.addDays(answeringCutoff, 1), timeZone: cycle.timeZone }, payload: { reviewId: review.id } });
  if (cycle.schedule.reminder === 'off') return;
  const dates = new Set([on, answeringDue]);
  if (cycle.schedule.reminder !== 'light') {
    dates.add(nominationDate(cycle));
    for (let date = LocalDate.addDays(answeringDue, 4); date <= answeringCutoff && dates.size < 32; date = LocalDate.addDays(date, 4)) dates.add(date);
  }
  for (const date of dates) {
    if (date < on || date > cycle.schedule.answeringCutoff) continue;
    await schedule(ctx, reminder, { subject, key: `reminder:${review.id}:${date}`, due: { date, timeZone: cycle.timeZone }, payload: { reviewId: review.id, on: date } });
  }
}

/** Caller holds the review lock; the anonymous Collection is permanently closed before the stage moves. */
export async function advanceInput(ctx: CommandContext, review: Review, expired = false) {
  if (review.state !== 'collecting') return review.state;
  const raters = await ctx.tx.select().from(performanceReviewRater).where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.reviewId, review.id)));
  const outstanding = raters.filter(row => !TERMINAL_RATER_STATES.includes(row.state));
  if (outstanding.length && !expired) return review.state;
  for (const row of outstanding) {
    await ctx.tx.update(performanceReviewRater).set({ state: 'not_answered', version: row.version + 1 }).where(eq(performanceReviewRater.id, row.id));
  }
  const form = await anonymousFormOf(ctx, review.id);
  let flags = review.flags;
  if (form) {
    await closeCollection(ctx, { collectionId: form.collectionId });
    const result = await raterGroupResults(ctx, { collectionId: form.collectionId, relations: ANONYMOUS_RELATIONS });
    if (result.cut === 'none') flags = [...new Set([...flags, 'insufficient_input' as const])];
  }
  if (outstanding.some(row => row.relation === 'manager')) flags = [...new Set([...flags, 'manager_answer_missing' as const])];
  await ctx.tx.update(performanceReview).set({ state: 'concluding', flags, updatedAt: ctx.clock.now(), version: review.version + 1 }).where(eq(performanceReview.id, review.id));
  await recordAuditEvent(ctx, {
    action: 'performance.review.input_closed', subject: { kind: reviewKind, id: review.id, personId: review.personId, legalEntityId: review.legalEntityId, employmentRelationshipId: review.relationshipId },
    changes: [
      { table: performanceReview, id: review.id, fields: [{ column: performanceReview.state, from: 'collecting', to: 'concluding' }] },
      ...outstanding.map(row => ({ table: performanceReviewRater, id: row.id, fields: [{ column: performanceReviewRater.state, from: row.state, to: 'not_answered' }] })),
    ],
  });
  return 'concluding' as const;
}

export async function onNominationCutoff(ctx: CommandContext, work: DueWork<z.infer<typeof payload>>) {
  const review = await lockReview(ctx, work.payload.reviewId);
  if (review.state === 'nominating') await confirmAtCutoff(ctx, review);
}

export async function onAnsweringCutoff(ctx: CommandContext, work: DueWork<z.infer<typeof payload>>) {
  let review = await lockReview(ctx, work.payload.reviewId);
  if (review.state === 'nominating') {
    await confirmAtCutoff(ctx, review);
    review = await lockReview(ctx, review.id);
  }
  await advanceInput(ctx, review, true);
}

export async function onRaterReminder(ctx: CommandContext, work: DueWork<z.infer<typeof reminderPayload>>) {
  const review = await lockReview(ctx, work.payload.reviewId);
  const cycle = reviewCycle(await findCycle(ctx, review.cycleId), review);
  const on = today(ctx.clock, cycle.timeZone);
  if (review.state !== 'collecting' || on !== work.payload.on || on > cycle.schedule.answeringCutoff) return;
  const rows = await ctx.tx.select().from(performanceReviewRater).where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.reviewId, review.id)));
  for (const row of rows) {
    if (!isAnonymousRelation(row.relation) || !['invited', 'in_progress'].includes(row.state)) continue;
    const relationships = await people(ctx).relationshipsOf(ctx, { personId: row.personId, on });
    if (!relationships.length) continue;
    await emit(ctx, { type: reminderType, recipients: [{ personId: row.personId }], subject: { kind: raterKind, id: row.id, personId: row.personId }, params: {}, key: `performance.rater_reminder:${row.id}:${on}` });
  }
}
