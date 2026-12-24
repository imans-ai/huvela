/**
 * What happens when a Movement's Approval Case resolves, and when the Acceptance it waits for is
 * given (ADR 0015 item 3). Applying is never a command of its own: it is the effect of the approved
 * case, in the deciding transaction, or of the recorded Acceptance once the case is approved.
 *
 * - Approved: the Movement is checked against the rows it was based on (changed: it goes back to its
 *   author as `stale`, nothing is written); its Documents are generated and the Acceptances the pack
 *   requires are asked, for the Organization; while a blocking one is pending, or cannot be asked
 *   for want of a Document, it stays `pending` (the audit event says which); otherwise every fact
 *   group is written at once through the Movement core (future-dated when ahead; a retroactive one
 *   raises Period Impacts through the Timeline writes), or, for a Correction Movement, written as
 *   Corrections. A hire is confirmed (Registration Number, then the same apply).
 * - Approved, for a Movement submitted asking its own case for the authority (ADR 0082):
 *   `authorized`, nothing generated, asked, written or told; `applyAuthorized` releases it later.
 * - Rejected: `rejected`. Returned: back to `draft`. Withdrawn, expired or cancelled: `withdrawn`.
 * - The person is told of every applied Movement about them.
 */
import { and, eq } from 'drizzle-orm';
import { type Resolution, caseState } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { reasonClassOf } from '../../relationships/core/domain/movement-types';
import { movementApplied } from '../../relationships/core/events';
import { movementKind } from '../../relationships/core/kinds';
import { type MovementSubject, applyMovement, inForce, ordered, writtenRowIds } from '../../relationships/core/movements';
import { factGroup } from '../../relationships/core/ports';
import { confirmDraft } from '../../relationships/core/relationships';
import { peopleMovement } from '../../relationships/core/schema';
import { authorizeOnApproval, endAuthority, findAuthority, markAuthorityApplied, settleRequested } from './authority-store';
import { afterResolution, staleGroups } from './domain/lifecycle';
import { generateMovementDocuments, requestMovementAcceptances, waitingForAcceptance, withdrawMovementAcceptances } from './documents';
import { refuse } from './errors';
import { notifyApplied, notifyStale } from './notices';
import { type MovementRow, auditSubject, findMovement, subjectOf, updateMovement } from './rows';

/** The groups of a Movement's values, registered, in writing order. */
function groupsOf(movement: MovementRow) {
  return ordered(Object.keys(movement.changes as Readonly<Record<string, unknown>>).map((code) => {
    const group = factGroup(code);
    if (!group) throw refuse('domain_rule_violated', 'group_not_registered', null, { group: code });
    return group;
  }));
}

/** The groups whose row in force on the effective date is not the one the Movement was based on. */
export async function staleGroupsOf(ctx: CommandContext, movement: MovementRow, subject: MovementSubject): Promise<string[]> {
  const current = await inForce(ctx, groupsOf(movement), subject.id, movement.effectiveDate);
  return staleGroups(movement.basedOn as Readonly<Record<string, string | null>>, Object.fromEntries([...current].map(([code, item]) => [code, item.rowId])));
}

/** Sends a Movement back to its author because what it was based on changed. */
export async function markStale(ctx: CommandContext, movement: MovementRow, subject: MovementSubject, groups: readonly string[]): Promise<MovementRow> {
  const stale = await updateMovement(ctx, movement, { state: 'stale' });
  await recordAuditEvent(ctx, {
    action: 'people.movement.stale',
    subject: auditSubject(movement.id, subject, movementKind),
    reason: `Changed since it was proposed: ${groups.join(', ')}`,
    changes: [{ table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: movement.state, to: 'stale' }] }],
  });
  await withdrawMovementAcceptances(ctx, movement.id, 'The movement went back to its author');
  await notifyStale(ctx, { movementId: movement.id, requestedBy: movement.requestedBy, subject, type: movement.type, effectiveDate: movement.effectiveDate, version: stale.version });
  return stale;
}

/**
 * Writes a Correction Movement: every group as a Correction from the corrected Movement's effective
 * date (the rows it supersedes stay, for "as known at"), the rows written recorded on it, the
 * Movement applied and immutable, and
 * `people.movement.applied.v1` with the corrected Movement.
 */
export async function applyCorrection(ctx: CommandContext, movement: MovementRow, subject: MovementSubject): Promise<MovementRow> {
  const changes = movement.changes as Readonly<Record<string, unknown>>;
  const groups = groupsOf(movement);
  const reason = `Correction of movement ${movement.correctsMovementId}`;
  const written: Record<string, readonly Id[]> = {};
  for (const group of groups) {
    if (!group.correct) throw refuse('domain_rule_violated', 'group_not_correctable', null, { group: group.id });
    const write = await group.correct(ctx, { relationshipId: subject.id, value: changes[group.id], from: movement.effectiveDate, reason, movementId: movement.id });
    written[group.id] = writtenRowIds(write);
  }
  const [row] = await ctx.tx.update(peopleMovement)
    .set({ state: 'applied', appliedAt: ctx.clock.now(), written, version: movement.version + 1 })
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'people.movement.applied',
    subject: auditSubject(movement.id, subject, movementKind),
    reason,
    changes: [{ table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: movement.state, to: 'applied' }, peopleMovement.written] }],
  });
  await publish(ctx, movementApplied, {
    subject: { kind: movementKind, id: movement.id },
    legalEntityId: subject.legalEntityId,
    data: {
      movementId: movement.id,
      relationshipId: subject.id,
      personId: subject.personId,
      legalEntityId: subject.legalEntityId,
      type: movement.type,
      reasonClass: reasonClassOf(movement.reasonCode),
      effectiveDate: movement.effectiveDate,
      factGroups: groups.map(group => group.id),
      correctsMovementId: movement.correctsMovementId,
      batchId: movement.batchId,
    },
  });
  return row!;
}

/** Applies an approved Movement that waits for nothing: the hire through its confirmation, a Correction as Corrections, any other through the Movement core. */
export async function applyNow(ctx: CommandContext, movement: MovementRow): Promise<MovementRow> {
  const { relationship, subject } = await subjectOf(ctx, movement.relationshipId, { lock: true });
  let applied: MovementRow;
  if (movement.type === 'hire') {
    await confirmDraft(ctx, relationship, {});
    applied = await findMovement(ctx, movement.id);
  }
  else if (movement.correctsMovementId !== null) {
    applied = await applyCorrection(ctx, movement, subject);
  }
  else {
    applied = await applyMovement(ctx, movement, subject);
  }
  await notifyApplied(ctx, { movementId: movement.id, subject, type: movement.type, effectiveDate: movement.effectiveDate, correction: movement.correctsMovementId !== null });
  return applied;
}

/** Why an approved Movement waits with nothing asked: the Acceptances no Document could carry. */
export const unaskedReason = (codes: readonly string[]) => `No document to accept for: ${codes.join(', ')}. Store it about the movement and ask for the acceptance.`;

/** An approved Movement: authorized (when it asked its own case for the authority), stale, waiting for an Acceptance, or applied. */
async function onApproved(ctx: CommandContext, movement: MovementRow): Promise<MovementRow> {
  const { subject, timeZone } = await subjectOf(ctx, movement.relationshipId);
  if (await authorizeOnApproval(ctx, movement, subject, timeZone)) return findMovement(ctx, movement.id);
  const stale = movement.type === 'hire' ? [] : await staleGroupsOf(ctx, movement, subject);
  if (stale.length > 0) return markStale(ctx, movement, subject, stale);
  const documents = await generateMovementDocuments(ctx, movement, subject);
  const { waiting, missing } = await requestMovementAcceptances(ctx, movement, subject, documents);
  const next = afterResolution({ resolution: 'approved', stale: false, waitingForAcceptance: waiting });
  if (next === 'pending') {
    await recordAuditEvent(ctx, {
      action: 'people.movement.awaiting_acceptance',
      subject: auditSubject(movement.id, subject, movementKind),
      ...(missing.length > 0 ? { reason: unaskedReason(missing) } : {}),
      changes: [{ table: peopleMovement, id: movement.id, fields: [peopleMovement.state] }],
    });
    return movement;
  }
  return applyNow(ctx, movement);
}

/**
 * Applies one Movement whose authority another record holds (a Movement Batch's case), in the
 * caller's transaction: the same path as an approved Movement of its own (stale check, Documents,
 * the Acceptances the pack requires, the write, the person told). The caller has checked that the
 * Movement is `pending` under that authority.
 */
export async function applyApproved(ctx: CommandContext, movement: MovementRow): Promise<MovementRow> {
  return onApproved(ctx, movement);
}

/** The approvals module's `onResolved` for every Movement Request Type. */
export async function resolveMovement(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const movement = await findMovement(ctx, resolution.subject.id, { lock: true });
  // A case of an earlier revision, or a Movement already settled elsewhere, changes nothing.
  if (movement.state !== 'pending' || movement.approvalCaseId !== resolution.caseId) return;
  if (resolution.state === 'approved') {
    await onApproved(ctx, movement);
    return;
  }
  const next = afterResolution({ resolution: resolution.state, stale: false, waitingForAcceptance: false });
  if (next === 'apply' || next === 'pending') return;
  const { subject } = await subjectOf(ctx, movement.relationshipId);
  await updateMovement(ctx, movement, { state: next });
  await recordAuditEvent(ctx, {
    action: `people.movement.${next === 'draft' ? 'returned' : next}`,
    subject: auditSubject(movement.id, subject, movementKind),
    changes: [{ table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: movement.state, to: next }] }],
  });
  if (next !== 'draft') {
    await withdrawMovementAcceptances(ctx, movement.id, `The movement was ${next}`);
    await settleRequested(ctx, movement.id);
  }
}

/**
 * The person gave an Acceptance a Movement asked for (`documents.acceptance.recorded.v1`): a
 * pending Movement whose case is approved and that waits for nothing else is applied, unless it
 * went stale meanwhile. Idempotent: anything else is left as it is.
 */
export async function onAcceptanceGiven(ctx: CommandContext, movementId: Id): Promise<void> {
  const movement = await findMovement(ctx, movementId, { lock: true }).catch((error: unknown) => {
    if (HuvelaError.is(error, 'not_found')) return null;
    throw error;
  });
  if (movement?.state === 'authorized') {
    await releaseAfterAcceptance(ctx, movement);
    return;
  }
  if (!movement || movement.state !== 'pending' || movement.approvalCaseId === null) return;
  const decided = await caseState(ctx, { caseId: movement.approvalCaseId });
  if (decided?.state !== 'approved') return;
  if (await waitingForAcceptance(ctx, movement)) return;
  const { subject } = await subjectOf(ctx, movement.relationshipId);
  const stale = movement.type === 'hire' ? [] : await staleGroupsOf(ctx, movement, subject);
  if (stale.length > 0) {
    await markStale(ctx, movement, subject, stale);
    return;
  }
  await applyNow(ctx, movement);
}

/**
 * An Acceptance an Authorized Movement waited for at its release was given: once it waits for
 * nothing else it is applied under its authority, unless it went stale meanwhile (it goes back to
 * its author and its authority ends). Idempotent.
 */
async function releaseAfterAcceptance(ctx: CommandContext, movement: MovementRow): Promise<void> {
  const authority = await findAuthority(ctx, movement.id, { lock: true });
  if (authority?.state !== 'releasing') return;
  if (await waitingForAcceptance(ctx, movement)) return;
  const { subject } = await subjectOf(ctx, movement.relationshipId);
  const stale = await staleGroupsOf(ctx, movement, subject);
  if (stale.length > 0) {
    await markStale(ctx, movement, subject, stale);
    await endAuthority(ctx, { authority, movement, subject, outcome: 'stale', reason: `Changed since it was authorised: ${stale.join(', ')}` });
    return;
  }
  await applyNow(ctx, movement);
  await markAuthorityApplied(ctx, authority);
}
