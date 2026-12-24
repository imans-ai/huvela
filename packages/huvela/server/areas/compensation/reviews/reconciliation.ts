/**
 * Reconciliation of a frozen population. Nothing that happens to the people of a review changes it
 * by itself: `reconcileReview` (run from the review page, and by the Movement reaction for applied
 * Movements) lists what changed since launch as items, and `resolveReconciliationItem` lets a
 * compensation holder `keep` the row as it is, `include` a new eligible hire, or `exclude` a row
 * with a note (a row already approved has its Authorized Movement withdrawn; the others of its
 * package keep theirs).
 */
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type Finding, type ReconciliationKind, findingKey, reconcile } from './domain/reconcile';
import { issueUnitGrants } from './grants';
import { MANAGE, actorOf, notFound, optionalText, refuse, requirePermission, reviewToday } from './kinds';
import { onRowMovementApplied, withdrawRow } from './landing';
import { baselinesOf, candidatesOf, protectedLeaveOf } from './population';
import { type ItemResolution, compensationReviewParticipant, compensationReviewReconciliationItem } from './schema';
import { type ReviewRow, budgetUnitsOf, findReview, participantSubject, participantsOf, requireState, reviewSubject, updateParticipant } from './store';

const OPEN_STATES = ['planning', 'calibration', 'in_approval', 'approved'] as const;

/** Writes the findings not listed yet; returns how many are new. */
export async function recordFindings(ctx: CommandContext, review: ReviewRow, findings: readonly (Finding & { readonly personId: Id; readonly legalEntityId: Id; readonly movementId?: Id | null })[]): Promise<number> {
  let added = 0;
  for (const finding of findings) {
    const inserted = await ctx.tx.insert(compensationReviewReconciliationItem).values({
      organizationId: ctx.organization.id,
      reviewId: review.id,
      relationshipId: finding.relationshipId,
      personId: finding.personId,
      legalEntityId: finding.legalEntityId,
      kind: finding.kind,
      key: findingKey(finding, finding.movementId ?? null),
      movementId: finding.movementId ?? null,
    }).onConflictDoNothing().returning({ id: compensationReviewReconciliationItem.id });
    added += inserted.length;
  }
  return added;
}

/** Lists what changed in a review's population since launch. */
export const reconcileReview = defineCommand('compensation.reconcileReview', async (ctx, input: { id: Id }): Promise<{ readonly added: number }> => {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.id);
  requireState(review, [...OPEN_STATES]);
  const today = reviewToday(ctx);
  const units = await budgetUnitsOf(ctx, review.id);
  const participants = await participantsOf(ctx, review.id);
  const candidates = await candidatesOf(ctx, review, units, today);
  const findings = reconcile({
    frozen: participants.filter(row => row.state === 'included').map(row => ({ relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, jobId: row.baseline.jobId, unitId: row.baseline.unitId })),
    current: candidates.map(candidate => ({ relationshipId: candidate.relationshipId, legalEntityId: candidate.legalEntityId, jobId: candidate.jobId, unitId: candidate.unitId, end: candidate.end })),
    eligibleNow: new Set(candidates.filter(candidate => candidate.answer.eligible).map(candidate => candidate.relationshipId)),
    effectiveDate: review.effectiveDate,
  });
  const anchors = new Map<Id, { personId: Id; legalEntityId: Id }>();
  for (const row of participants) anchors.set(row.relationshipId, { personId: row.personId, legalEntityId: row.legalEntityId });
  for (const candidate of candidates) if (!anchors.has(candidate.relationshipId)) anchors.set(candidate.relationshipId, { personId: candidate.personId, legalEntityId: candidate.legalEntityId });
  const added = await recordFindings(ctx, review, findings.flatMap((finding) => {
    const anchor = anchors.get(finding.relationshipId);
    return anchor ? [{ ...finding, ...anchor }] : [];
  }));
  await recordAuditEvent(ctx, { action: 'compensation.review.reconciled', subject: reviewSubject(review), reason: `${added} new items` });
  return { added };
});

/** The kinds a Movement of a type reports. */
export const MOVEMENT_FINDINGS: Readonly<Record<string, ReconciliationKind>> = {
  pay_change: 'pay_change',
  job_change: 'job_change',
  transfer: 'entity_transfer',
  termination: 'terminated',
};

export interface ResolveItemInput {
  readonly itemId: Id;
  readonly resolution: ItemResolution;
  readonly note?: string | null;
}

/** Resolves a reconciliation item. Send the item's version. */
export const resolveReconciliationItem = defineCommand('compensation.resolveReconciliationItem', async (ctx, input: ResolveItemInput): Promise<{ readonly itemId: Id; readonly version: number }> => {
  requirePermission(ctx, MANAGE);
  const [item] = await ctx.tx.select().from(compensationReviewReconciliationItem)
    .where(and(eq(compensationReviewReconciliationItem.organizationId, ctx.organization.id), eq(compensationReviewReconciliationItem.id, input.itemId)))
    .for('update');
  if (!item) throw notFound('compensation_review_reconciliation_item');
  ctx.expectVersion(item.version);
  if (item.state !== 'open') throw refuse('domain_rule_violated', 'item_resolved', ['itemId']);
  const review = await findReview(ctx, item.reviewId, { lock: true });
  requireState(review, [...OPEN_STATES]);
  const note = optionalText(input.note);
  await authorize(ctx, { capability: MANAGE, subject: { personId: item.personId, relationshipId: item.relationshipId, legalEntityId: item.legalEntityId }, classes: ['compensation', 'compensation_planning'] });
  const [participant] = await participantsOf(ctx, review.id, { lock: true }).then(rows => rows.filter(row => row.relationshipId === item.relationshipId));
  if (input.resolution === 'exclude') {
    if (!participant) throw refuse('domain_rule_violated', 'not_in_review', ['resolution']);
    if (note === null) throw refuse('invalid_input', 'required', ['note']);
    if (participant.landing === 'landed') throw refuse('domain_rule_violated', 'row_landed', ['resolution']);
    await withdrawRow(ctx, participant, note);
    await updateParticipant(ctx, participant, { state: 'excluded', exclusionReason: note, landing: participant.landing === 'pending' ? 'pending' : 'excluded' });
  }
  if (input.resolution === 'include') {
    if (participant) throw refuse('domain_rule_violated', 'already_in_review', ['resolution']);
    if (review.state !== 'planning' && review.state !== 'calibration') throw refuse('domain_rule_violated', 'review_state', ['resolution'], { state: review.state });
    await includeRelationship(ctx, review, item.relationshipId);
  }
  const [resolved] = await ctx.tx.update(compensationReviewReconciliationItem)
    .set({ state: 'resolved', resolution: input.resolution, note, resolvedBy: actorOf(ctx), resolvedAt: ctx.clock.now(), version: item.version + 1 })
    .where(and(eq(compensationReviewReconciliationItem.organizationId, ctx.organization.id), eq(compensationReviewReconciliationItem.id, item.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'compensation.review.item_resolved',
    subject: participant ? participantSubject(participant) : reviewSubject(review),
    ...(note ? { reason: note } : {}),
    changes: [{ table: compensationReviewReconciliationItem, id: item.id, fields: [{ column: compensationReviewReconciliationItem.resolution, to: input.resolution }] }],
  });
  return { itemId: resolved!.id, version: resolved!.version };
});

/** Adds an eligible relationship to a launched review, frozen as at launch (with today's pay reading). */
async function includeRelationship(ctx: CommandContext, review: ReviewRow, relationshipId: Id): Promise<void> {
  const today = reviewToday(ctx);
  const units = await budgetUnitsOf(ctx, review.id);
  const candidate = (await candidatesOf(ctx, review, units, today)).find(item => item.relationshipId === relationshipId);
  if (!candidate || !candidate.placement) throw refuse('domain_rule_violated', 'not_eligible', ['resolution']);
  const baseline = (await baselinesOf(ctx, [candidate], today)).get(relationshipId)!;
  const leave = await protectedLeaveOf(ctx, review, [relationshipId]);
  await ctx.tx.insert(compensationReviewParticipant).values({
    organizationId: ctx.organization.id,
    reviewId: review.id,
    relationshipId,
    personId: candidate.personId,
    legalEntityId: candidate.legalEntityId,
    budgetUnitId: candidate.placement.budgetUnitId,
    routedUpward: candidate.placement.routedUpward,
    plannedByCompensation: candidate.placement.plannedByCompensation,
    currency: baseline.currency,
    baseline,
    proration: candidate.proration,
    protectedLeave: leave.get(relationshipId) ?? null,
  });
  const participants = await participantsOf(ctx, review.id);
  for (const unit of units) await issueUnitGrants(ctx, review, unit, units, participants);
}

/**
 * `people.movement.applied.v1`: a row that waited for an Acceptance landed; otherwise a Movement of
 * a participant of an open review is listed for reconciliation (never changing the review). Idempotent.
 */
export async function onMovementForReviews(
  ctx: CommandContext,
  event: { readonly movementId: Id; readonly relationshipId: Id; readonly personId: Id; readonly legalEntityId: Id; readonly type: string },
): Promise<void> {
  if (await onRowMovementApplied(ctx, event.movementId)) return;
  const kind = MOVEMENT_FINDINGS[event.type];
  if (!kind) return;
  const rows = await ctx.tx.select({ reviewId: compensationReviewParticipant.reviewId }).from(compensationReviewParticipant)
    .where(and(eq(compensationReviewParticipant.organizationId, ctx.organization.id), eq(compensationReviewParticipant.relationshipId, event.relationshipId), eq(compensationReviewParticipant.state, 'included')));
  for (const { reviewId } of rows) {
    const review = await findReview(ctx, reviewId);
    if (!(OPEN_STATES as readonly string[]).includes(review.state)) continue;
    const added = await recordFindings(ctx, review, [{ relationshipId: event.relationshipId, kind, personId: event.personId, legalEntityId: event.legalEntityId, movementId: event.movementId }]);
    if (added > 0) await recordAuditEvent(ctx, { action: 'compensation.review.reconciled', subject: reviewSubject(review), reason: `${added} new items` });
  }
}
