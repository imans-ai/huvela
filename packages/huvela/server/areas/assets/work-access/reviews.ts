/**
 * Access Reviews (ADR 0085). At a resource's review interval after activation, due work opens a
 * review of the Work Access; the line manager answers it (`huvela.work_access.review` under the
 * reporting-line rule), else the resource owner. `keep` schedules the next one; `remove` requests
 * the removal now. Unanswered for fourteen days it is overdue and goes to the Custodians. Silence
 * never removes access.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { noPermission, notFound, refuse } from '../equipment/errors';
import { authorizeHolder } from '../equipment/holders';
import { actorId, text } from '../equipment/shared';
import { REVIEW_ESCALATION_DAYS } from './domain/model';
import { WORK_ACCESS_REVIEW, accessReviewKind, workAccessKind } from './kinds';
import { accessCustodiansOf, accessQueueType, reviewDueType } from './notices';
import { findAccess, reviewKey, writeRemovalRequest } from './records';
import { findWorkResource } from './resources';
import { assetsAccessReview, assetsWorkAccess } from './schema';
import { accessReviewDueWork, accessReviewEscalationWork } from './work-kinds';

export type AccessReviewRow = typeof assetsAccessReview.$inferSelect;

const today = (ctx: OperationContext) => Instant.inZone(ctx.clock.now(), TimeZone.utc).date;

export const reviewSubject = (row: Pick<AccessReviewRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: accessReviewKind,
  id: row.id,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});

/** The Person who reviews a relationship's access: its line manager, else the resource owner. */
export async function reviewerOf(ctx: OperationContext, relationshipId: Id, ownerPersonId: Id | null): Promise<Id | null> {
  const manager = await people(ctx).managerOf(ctx, { relationshipId, on: today(ctx) });
  if (manager.relationshipId) {
    const facts = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
    if (facts) return facts.personId;
  }
  return ownerPersonId;
}

/** Opens a review of an active access; the due work and the demo seed come here. */
export async function openReview(ctx: CommandContext, accessId: Id, options: { dueOn?: LocalDate; newId?: Id } = {}): Promise<AccessReviewRow | null> {
  const access = await findAccess(ctx, accessId);
  if (access.state !== 'active') return null;
  const [open] = await ctx.tx.select({ id: assetsAccessReview.id }).from(assetsAccessReview)
    .where(and(eq(assetsAccessReview.organizationId, ctx.organization.id), eq(assetsAccessReview.workAccessId, access.id), eq(assetsAccessReview.state, 'open')));
  if (open) return null;
  const dueOn = options.dueOn ?? access.nextReviewOn ?? today(ctx);
  const [row] = await ctx.tx.insert(assetsAccessReview).values({
    organizationId: ctx.organization.id,
    ...(options.newId ? { id: options.newId } : {}),
    workAccessId: access.id,
    relationshipId: access.relationshipId,
    personId: access.personId,
    legalEntityId: access.legalEntityId,
    dueOn,
    state: 'open',
  }).returning();
  await schedule(ctx, accessReviewEscalationWork, {
    subject: { kind: accessReviewKind, id: row!.id },
    key: `access-review-escalation:${row!.id}`,
    due: { date: LocalDate.addDays(dueOn, REVIEW_ESCALATION_DAYS), timeZone: TimeZone.utc },
    payload: { reviewId: row!.id },
  });
  await recordAuditEvent(ctx, { action: 'assets.access_review.opened', subject: reviewSubject(row!) });
  const resource = await findWorkResource(ctx, access.workResourceId);
  const reviewer = await reviewerOf(ctx, access.relationshipId, resource.ownerPersonId);
  if (reviewer) await emit(ctx, { type: reviewDueType, recipients: [{ personId: reviewer }], subject: reviewSubject(row!), params: { dueOn }, key: `assets.access_review:${row!.id}` });
  return row!;
}

export async function onReviewDue(ctx: CommandContext, accessId: Id): Promise<void> {
  await openReview(ctx, accessId);
}

/** Fourteen days unanswered: the review is overdue and the Custodians are told; nothing is removed. */
export async function onReviewEscalation(ctx: CommandContext, reviewId: Id): Promise<void> {
  const [row] = await ctx.tx.select().from(assetsAccessReview)
    .where(and(eq(assetsAccessReview.organizationId, ctx.organization.id), eq(assetsAccessReview.id, reviewId))).for('update');
  if (!row || row.state !== 'open' || row.escalatedAt !== null) return;
  const access = await findAccess(ctx, row.workAccessId);
  if (access.state !== 'active') return;
  await ctx.tx.update(assetsAccessReview).set({ escalatedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(assetsAccessReview.organizationId, ctx.organization.id), eq(assetsAccessReview.id, row.id)));
  await recordAuditEvent(ctx, { action: 'assets.access_review.escalated', subject: reviewSubject(row) });
  const resource = await findWorkResource(ctx, access.workResourceId);
  const recipients = await accessCustodiansOf(ctx, { legalEntityId: row.legalEntityId, relationshipId: row.relationshipId, namedPersonId: resource.custodianPersonId });
  if (recipients.length > 0) await emit(ctx, { type: accessQueueType, recipients, subject: { ...reviewSubject(row), relationshipId: row.relationshipId }, params: { section: 'reviews' }, key: `assets.access_review_overdue:${row.id}` });
}

export interface AnswerReviewInput {
  readonly reviewId: Id;
  readonly answer: 'keep' | 'remove';
  readonly note?: string | null;
}

/** The reviewer answers: keep (the next review is scheduled) or remove (the removal is requested now). */
export const answerReview = defineCommand('assets.answerReview', async (ctx, input: AnswerReviewInput): Promise<{ id: Id; version: number }> => {
  const [row] = await ctx.tx.select().from(assetsAccessReview)
    .where(and(eq(assetsAccessReview.organizationId, ctx.organization.id), eq(assetsAccessReview.id, input.reviewId))).for('update');
  if (!row) throw notFound('access_review');
  ctx.expectVersion(row.version);
  if (row.state !== 'open') throw refuse('domain_rule_violated', 'review_answered');
  const access = await findAccess(ctx, row.workAccessId);
  if (access.state !== 'active') throw refuse('domain_rule_violated', 'access_not_active');
  const resource = await findWorkResource(ctx, access.workResourceId);
  const me = await linkedPersonOf(ctx);
  if (!ctx.can(WORK_ACCESS_REVIEW) || me === null || me === row.personId || me !== await reviewerOf(ctx, row.relationshipId, resource.ownerPersonId)) throw noPermission(WORK_ACCESS_REVIEW);
  if (me !== resource.ownerPersonId) await authorizeHolder(ctx, WORK_ACCESS_REVIEW, row);
  const note = text(input.note);
  const state = input.answer === 'keep' ? 'kept' : 'removal_requested';
  const [updated] = await ctx.tx.update(assetsAccessReview).set({ state, answeredAt: ctx.clock.now(), answeredBy: actorId(ctx), note, version: row.version + 1 })
    .where(and(eq(assetsAccessReview.organizationId, ctx.organization.id), eq(assetsAccessReview.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: `assets.access_review.${state}`,
    subject: reviewSubject(row),
    changes: [{ table: assetsAccessReview, id: row.id, fields: [{ column: assetsAccessReview.state, from: row.state, to: state }, assetsAccessReview.note] }],
  });
  if (input.answer === 'remove') {
    await writeRemovalRequest(ctx, { accessId: access.id, reason: note ?? 'access_review', authorized: true });
  }
  else if (resource.reviewIntervalDays) {
    const next = LocalDate.addDays(today(ctx), resource.reviewIntervalDays);
    await ctx.tx.update(assetsWorkAccess).set({ nextReviewOn: next })
      .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.id, access.id)));
    await schedule(ctx, accessReviewDueWork, {
      subject: { kind: workAccessKind, id: access.id },
      key: reviewKey(access.id, next),
      due: { date: next, timeZone: TimeZone.utc },
      payload: { accessId: access.id },
    });
  }
  return { id: updated!.id, version: updated!.version };
});
