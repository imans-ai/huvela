/**
 * Landing at release (ADR 0062, ADR 0175).
 *
 * - `release(ctx, { rowIds })`: applies each ready row's Authorized Movement (`applyAuthorized`:
 *   the pack review, the required Acceptances and the stale check run then). A row lands, waits
 *   for an Acceptance, or goes stale; one row never holds the others. Releasing a row already
 *   landed changes nothing.
 * - `markCommunicated`: the communicator (the row's planner, or compensation) marks the
 *   conversation held; the row is released then.
 * - The due work `compensation.releaseDue` releases every ready row on the release date.
 * - `resolveStaleRow`: `keep` authorises the approved absolute pay and Job again and lands it
 *   without a new decision; `exclude` takes the row out with a reason. A different amount or Job
 *   needs a new package (an Off-cycle Pay Change today).
 * - When a row lands, its letter is stored as the Person's Document with the Movement.
 * - Reactions: an authority that ended unused (withdrawn elsewhere, expired, stale) sends its row
 *   to the stale worklist; an Acceptance given later lands the row that waited for it.
 */
import { and, eq } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, commandSavepoint, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { applyAuthorized, withdrawAuthorized } from '../../people';
import { subtreeOf } from './domain/hierarchy';
import { MANAGE, PLAN, RELEASE, refuse, requirePermission, requiredText, reviewToday } from './kinds';
import { deliverLetter } from './letters';
import { DECISION_PACKAGE, reauthorizeRow } from './packages';
import { nodesOf } from './population';
import { type LandingState, compensationReviewParticipant } from './schema';
import {
  type ParticipantRow, type ReviewRow, budgetUnitsOf, findParticipant, findReview, participantSubject, participantsOf, requireState, reviewSubject, updateParticipant,
  writeSubject,
} from './store';

export interface ReleasedRow {
  readonly participantId: Id;
  readonly landing: LandingState;
}

/** Applies one ready row; the landing state it reached. */
async function releaseRow(ctx: CommandContext, review: ReviewRow, row: ParticipantRow): Promise<ParticipantRow> {
  if (row.landing !== 'ready' || !row.movementId) return row;
  const view = await applyAuthorized(ctx, { movementId: row.movementId });
  if (view.state === 'applied') {
    const landed = await updateParticipant(ctx, row, { landing: 'landed', landingNote: null });
    await deliverLetter(ctx, review, landed);
    return landed;
  }
  if (view.state === 'stale') return updateParticipant(ctx, row, { landing: 'stale', landingNote: 'basis_changed' });
  if (view.authority.state === 'releasing') return updateParticipant(ctx, row, { landing: 'awaiting_acceptance' });
  return row;
}

/** Releases rows of one review, in the caller's command; records one audit event when anything moved. */
export async function releaseRows(ctx: CommandContext, review: ReviewRow, rows: readonly ParticipantRow[]): Promise<ReleasedRow[]> {
  const out: ReleasedRow[] = [];
  const moved: ParticipantRow[] = [];
  for (const row of rows) {
    let after = row;
    if (row.landing === 'ready' && row.movementId) {
      try {
        after = await commandSavepoint(ctx, isolated => releaseRow(isolated, review, row));
      }
      catch (error) {
        if (!HuvelaError.is(error) || !['invalid_input', 'domain_rule_violated', 'stale_dataset', 'not_found', 'unsupported'].includes(error.code)) throw error;
        after = await updateParticipant(ctx, row, { landing: 'failed', landingNote: error.i18nKey });
      }
    }
    if (after.landing !== row.landing) moved.push(after);
    out.push({ participantId: after.id, landing: after.landing });
  }
  if (moved.length > 0) {
    await recordAuditEvent(ctx, {
      action: 'compensation.review.released',
      subject: reviewSubject(review),
      reason: moved.map(row => `${row.id}:${row.landing}`).join(', '),
      changes: moved.map(row => ({ table: compensationReviewParticipant, id: row.id, fields: [{ column: compensationReviewParticipant.landing, from: 'ready', to: row.landing }] })),
    });
  }
  return out;
}

/** Releases the given ready rows (one review at a time per row). */
export const release = defineCommand('compensation.releaseReviewRows', async (ctx, input: { rowIds: readonly Id[] }): Promise<ReleasedRow[]> => {
  requirePermission(ctx, RELEASE);
  if (input.rowIds.length === 0) throw refuse('invalid_input', 'required', ['rowIds']);
  const out: ReleasedRow[] = [];
  let any = false;
  for (const id of [...new Set(input.rowIds)]) {
    const row = await findParticipant(ctx, id, { lock: true });
    const review = await findReview(ctx, row.reviewId);
    requireState(review, ['in_approval', 'approved']);
    await authorize(ctx, { capability: RELEASE, subject: writeSubject(row), classes: ['compensation'] });
    if (row.landing === 'ready' && !row.communicatedAt && reviewToday(ctx) < review.releaseDate) throw refuse('domain_rule_violated', 'release_not_due', ['rowIds']);
    const [result] = await releaseRows(ctx, review, [row]);
    if (result!.landing !== row.landing) any = true;
    out.push(result!);
  }
  if (!any) {
    const first = await findParticipant(ctx, input.rowIds[0]!);
    await recordAuditEvent(ctx, { action: 'compensation.review.release_repeated', subject: participantSubject(first) });
  }
  return out;
});

/** The communicator marks the outcome conversation held; the rows are released then. */
export const markCommunicated = defineCommand('compensation.markCommunicated', async (ctx, input: { participantIds: readonly Id[] }): Promise<ReleasedRow[]> => {
  if (input.participantIds.length === 0) throw refuse('invalid_input', 'required', ['participantIds']);
  const person = await linkedPersonOf(ctx);
  const out: ReleasedRow[] = [];
  for (const id of [...new Set(input.participantIds)]) {
    let row = await findParticipant(ctx, id, { lock: true });
    const review = await findReview(ctx, row.reviewId);
    requireState(review, ['in_approval', 'approved']);
    const units = await budgetUnitsOf(ctx, review.id);
    const nodes = nodesOf(units);
    const planner = person !== null && units.some(unit => unit.plannerPersonId === person && subtreeOf(nodes, unit.id).has(row.budgetUnitId));
    const named = person !== null && row.communicatorPersonId === person;
    if (planner || named) {
      requirePermission(ctx, PLAN);
      await authorize(ctx, { capability: PLAN, subject: writeSubject(row), classes: ['compensation'] });
    }
    else {
      requirePermission(ctx, RELEASE);
      await authorize(ctx, { capability: RELEASE, subject: writeSubject(row), classes: ['compensation'] });
    }
    if (row.landing !== 'ready') throw refuse('domain_rule_violated', 'row_not_ready', ['participantIds'], { state: row.landing });
    row = await updateParticipant(ctx, row, { communicatedAt: ctx.clock.now(), communicatorPersonId: row.communicatorPersonId ?? person });
    await recordAuditEvent(ctx, {
      action: 'compensation.review.communicated',
      subject: participantSubject(row),
      changes: [{ table: compensationReviewParticipant, id: row.id, fields: [compensationReviewParticipant.communicatedAt] }],
    });
    const [result] = await releaseRows(ctx, review, [row]);
    out.push(result!);
  }
  return out;
});

/** The release date arrived: every ready row of the review is released (the due work's handler). */
export async function onReleaseDue(ctx: CommandContext, reviewId: Id): Promise<void> {
  const review = await findReview(ctx, reviewId);
  if ((review.state !== 'in_approval' && review.state !== 'approved') || reviewToday(ctx) < review.releaseDate) return;
  const ready = (await participantsOf(ctx, review.id, { lock: true })).filter(row => row.landing === 'ready');
  await releaseRows(ctx, review, ready);
}

export interface StaleResolution {
  readonly participantId: Id;
  /** `keep`: land the approved absolute pay and Job; `exclude`: take the row out. */
  readonly resolution: 'keep' | 'exclude';
  readonly reason: string;
}

/** Resolves a stale (or failed) row from the landing worklist. Send the row's version. */
export const resolveStaleRow = defineCommand('compensation.resolveStaleRow', async (ctx, input: StaleResolution): Promise<ReleasedRow> => {
  requirePermission(ctx, MANAGE);
  const reason = requiredText(input.reason, 'reason', 500);
  const row = await findParticipant(ctx, input.participantId, { lock: true });
  ctx.expectVersion(row.version);
  const review = await findReview(ctx, row.reviewId);
  requireState(review, ['in_approval', 'approved']);
  if (row.landing !== 'stale' && row.landing !== 'failed') throw refuse('domain_rule_violated', 'row_not_stale', ['participantId'], { state: row.landing });
  await authorize(ctx, { capability: MANAGE, subject: writeSubject(row), classes: ['compensation', 'compensation_planning'] });
  let after: ParticipantRow;
  if (input.resolution === 'exclude') {
    if (row.landing === 'failed' && row.movementId) await withdrawAuthorized(ctx, { movementId: row.movementId, reason });
    after = await updateParticipant(ctx, row, { landing: 'excluded', landingNote: null, exclusionReason: reason });
  }
  else {
    requirePermission(ctx, RELEASE);
    const authorized = row.landing === 'failed' && row.movementId
      ? await updateParticipant(ctx, row, { landing: 'ready' })
      : await reauthorizeRow(ctx, review, row);
    const [result] = await releaseRows(ctx, review, [authorized]);
    after = { ...authorized, landing: result!.landing };
  }
  await recordAuditEvent(ctx, {
    action: `compensation.review.stale_${input.resolution === 'keep' ? 'kept' : 'excluded'}`,
    subject: participantSubject(row),
    reason,
    changes: [{ table: compensationReviewParticipant, id: row.id, fields: [{ column: compensationReviewParticipant.landing, from: row.landing, to: after.landing }] }],
  });
  return { participantId: after.id, landing: after.landing };
});

/** `people.movementAuthority.ended.v1` for a package's authority: the row goes to the stale worklist. Idempotent. */
export async function onAuthorityEnded(ctx: CommandContext, event: { readonly kind: string; readonly ref: string | null; readonly movementId: Id; readonly outcome: string }): Promise<void> {
  if (event.kind !== DECISION_PACKAGE || !event.ref) return;
  const [row] = await ctx.tx.select().from(compensationReviewParticipant)
    .where(and(eq(compensationReviewParticipant.organizationId, ctx.organization.id), eq(compensationReviewParticipant.authorityRef, event.ref)))
    .for('update');
  if (!row || row.movementId !== event.movementId || (row.landing !== 'ready' && row.landing !== 'awaiting_acceptance')) return;
  const after = await updateParticipant(ctx, row, { landing: 'stale', landingNote: event.outcome });
  await recordAuditEvent(ctx, {
    action: 'compensation.review.row_stale',
    subject: participantSubject(row),
    reason: event.outcome,
    changes: [{ table: compensationReviewParticipant, id: row.id, fields: [{ column: compensationReviewParticipant.landing, from: row.landing, to: after.landing }] }],
  });
}

/** `people.movement.applied.v1` of a row that waited for an Acceptance: it landed. Idempotent. */
export async function onRowMovementApplied(ctx: CommandContext, movementId: Id): Promise<boolean> {
  const [row] = await ctx.tx.select().from(compensationReviewParticipant)
    .where(and(eq(compensationReviewParticipant.organizationId, ctx.organization.id), eq(compensationReviewParticipant.movementId, movementId)))
    .for('update');
  if (!row) return false;
  if (row.landing !== 'awaiting_acceptance') return true;
  const review = await findReview(ctx, row.reviewId);
  const landed = await updateParticipant(ctx, row, { landing: 'landed', landingNote: null });
  await deliverLetter(ctx, review, landed);
  await recordAuditEvent(ctx, {
    action: 'compensation.review.landed_after_acceptance',
    subject: participantSubject(row),
    changes: [{ table: compensationReviewParticipant, id: row.id, fields: [{ column: compensationReviewParticipant.landing, from: 'awaiting_acceptance', to: 'landed' }] }],
  });
  return true;
}

/** Withdraws a row's Authorized Movement (the row leaves the package's others untouched); used when a row is excluded after approval. */
export async function withdrawRow(ctx: CommandContext, row: ParticipantRow, reason: string): Promise<void> {
  if (row.movementId && (row.landing === 'ready' || row.landing === 'awaiting_acceptance')) await withdrawAuthorized(ctx, { movementId: row.movementId, reason });
}
