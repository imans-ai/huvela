/**
 * The Movement Authority rows (ADR 0175) and the steps the engine's commands share: the payload
 * hash, verification through the kind, the authority a Movement asks of its own Approval Case
 * (`people.movement_case`, ADR 0082), the move to `authorized`, the expiry due work and the end of
 * an authority that will not be used.
 */
import { createHash } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import { Id, newId } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { cancel, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { LocalDate, type TimeZone } from '../../../../kernel/time';
import { movementKind, relationshipToday } from '../../relationships/core/kinds';
import { type MovementSubject, actorOf } from '../../relationships/core/movements';
import { peopleMovement } from '../../relationships/core/schema';
import { type AuthorityKind, DEFAULT_VALID_FOR_DAYS, authorityKind } from './authority-kinds';
import {
  type AuthorityFinding, type AuthorityState, type AuthorizedPayload, NOTICE_REGIMES, type NoticeRegime, type TerminationInvariants, authorityRefusal, canonicalPayload, coveredPayload,
  payloadIssue,
} from './domain/authority';
import { refuse } from './errors';
import { movementAuthorityEnded } from './events';
import { type MovementRow, auditSubject, updateMovement } from './rows';
import { peopleMovementAuthority } from './schema';

export type AuthorityRow = typeof peopleMovementAuthority.$inferSelect;

/** The kind of a Movement's own Approval Case (ADR 0082). */
export const MOVEMENT_CASE_KIND = 'people.movement_case';
/** The types a Movement's own case may authorise: a termination decided once and applied at the Communication. */
export const MOVEMENT_CASE_TYPES = ['termination'] as const;

/**
 * The hash of what an authority covers, `sha256:<hex>` of the canonical covered payload. A kind's
 * verifier answers with the hash of the payload its record approved, taken with this function.
 */
export const authorityPayloadHash = (payload: AuthorizedPayload): string => `sha256:${createHash('sha256').update(canonicalPayload(payload), 'utf8').digest('hex')}`;

/**
 * The payload a Movement row carries. A termination's invariants are the Modality of its
 * termination facts and the notice regime given (`null` without either).
 */
export function payloadOf(movement: MovementRow, noticeRegime: NoticeRegime | null): AuthorizedPayload {
  const modality = movement.type === 'termination' ? movement.termination?.modality ?? null : null;
  const termination: TerminationInvariants | null = modality !== null && noticeRegime !== null ? { modality, noticeRegime } : null;
  return {
    relationshipId: movement.relationshipId,
    type: movement.type,
    effectiveDate: movement.effectiveDate,
    reasonCode: movement.reasonCode,
    changes: movement.changes as Readonly<Record<string, unknown>>,
    termination,
  };
}

/** The notice regime a termination's authority covers, or `null`. */
export function noticeRegimeOf(row: AuthorityRow): NoticeRegime | null {
  const regime = (row.covered as { readonly noticeRegime?: unknown }).noticeRegime;
  return typeof regime === 'string' && (NOTICE_REGIMES as readonly string[]).includes(regime) ? regime as NoticeRegime : null;
}

/** The authority of a Movement, or `null`. With `lock`, the row is locked until the command commits. */
export async function findAuthority(ctx: OperationContext, movementId: Id, options: { lock?: boolean } = {}): Promise<AuthorityRow | null> {
  const query = ctx.tx.select().from(peopleMovementAuthority)
    .where(and(eq(peopleMovementAuthority.organizationId, ctx.organization.id), eq(peopleMovementAuthority.movementId, movementId)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Whether another Movement already holds this authority, in whatever state. */
async function refUsed(ctx: OperationContext, kind: string, ref: string, movementId: Id | null): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: peopleMovementAuthority.id }).from(peopleMovementAuthority)
    .where(and(
      eq(peopleMovementAuthority.organizationId, ctx.organization.id),
      eq(peopleMovementAuthority.kind, kind),
      eq(peopleMovementAuthority.ref, ref),
      ...(movementId ? [ne(peopleMovementAuthority.movementId, movementId)] : []),
    ))
    .limit(1);
  return row !== undefined;
}

export async function updateAuthority(ctx: CommandContext, row: AuthorityRow, values: Partial<typeof peopleMovementAuthority.$inferInsert>): Promise<AuthorityRow> {
  const [updated] = await ctx.tx.update(peopleMovementAuthority).set({ ...values, version: row.version + 1 })
    .where(and(eq(peopleMovementAuthority.organizationId, ctx.organization.id), eq(peopleMovementAuthority.id, row.id)))
    .returning();
  return updated!;
}

/** The registered kind, or the typed refusal. */
export function kindOf(kind: string): AuthorityKind {
  const found = authorityKind(kind);
  if (!found) throw refuse('unsupported', 'authority_kind_unknown', ['authority', 'kind'], { kind });
  return found;
}

/**
 * Verifies an authority for a payload through its kind (ADR 0175): the record exists in the
 * Organization, decides about the same relationship, lists the type, is resolved, was not used by
 * another Movement and covers exactly this payload. Throws the typed refusal; returns what the
 * verifier found and the payload's hash.
 */
export async function verifyAuthority(
  ctx: OperationContext,
  input: { kind: string; ref: string; payload: AuthorizedPayload; movementId: Id | null },
): Promise<{ finding: AuthorityFinding; payloadHash: string }> {
  const issue = payloadIssue(input.payload);
  if (issue) throw refuse('invalid_input', issue, ['payload']);
  const kind = kindOf(input.kind);
  const payloadHash = authorityPayloadHash(input.payload);
  const finding = await kind.verify(ctx, { ref: input.ref });
  const used = await refUsed(ctx, input.kind, input.ref, input.movementId);
  const refusal = authorityRefusal({ finding, payload: input.payload, payloadHash, used });
  if (refusal) throw refuse(refusal === 'authority_not_found' ? 'invalid_input' : 'domain_rule_violated', refusal, ['authority'], { kind: input.kind });
  return { finding: finding!, payloadHash };
}

/** The last day an authority may be used: the caller's, or the kind's period from today. */
export function expiryOf(ctx: OperationContext, kind: AuthorityKind, requested: LocalDate | null | undefined): LocalDate {
  const today = relationshipToday(ctx);
  if (requested) {
    const day = LocalDate.parse(requested);
    if (LocalDate.compare(day, today) < 0) throw refuse('invalid_input', 'expiry_in_the_past', ['expiresOn']);
    return day;
  }
  return LocalDate.addDays(today, kind.validForDays ?? DEFAULT_VALID_FOR_DAYS);
}

// ---------------------------------------------------------------------------------------------
// expiry

/** Due work: an unused authority expires the day after its last day, in the Legal Entity's zone. */
export const authorityExpiryWork = defineWorkKind('people.movementAuthorityExpiry', z.object({ movementId: Id.schema, expiresOn: LocalDate.schema }));

const expiryKey = (movementId: Id) => `movement-authority:${movementId}`;

export async function scheduleExpiry(ctx: CommandContext, movementId: Id, expiresOn: LocalDate, timeZone: TimeZone): Promise<void> {
  await schedule(ctx, authorityExpiryWork, {
    subject: { kind: movementKind, id: movementId },
    key: expiryKey(movementId),
    due: { date: LocalDate.addDays(expiresOn, 1), timeZone },
    payload: { movementId, expiresOn },
  });
}

export const cancelExpiry = (ctx: CommandContext, movementId: Id) => cancel(ctx, authorityExpiryWork, { key: expiryKey(movementId) });

// ---------------------------------------------------------------------------------------------
// moving between states

/**
 * Makes a Movement `authorized` under a verified authority: the Movement's state, the authority row
 * (`authorized`, until its last day), the expiry due work and the audit event.
 */
export async function markAuthorized(
  ctx: CommandContext,
  input: {
    movement: MovementRow;
    subject: MovementSubject;
    timeZone: TimeZone;
    authority: AuthorityRow | null;
    kind: string;
    ref: string;
    payload: AuthorizedPayload;
    finding: AuthorityFinding;
    payloadHash: string;
    expiresOn: LocalDate;
  },
): Promise<{ movement: MovementRow; authority: AuthorityRow }> {
  const values = {
    kind: input.kind,
    ref: input.ref,
    revision: input.finding.revision,
    state: 'authorized' as const,
    covered: coveredPayload(input.payload),
    payloadHash: input.payloadHash,
    expiresOn: input.expiresOn,
    authorizedAt: ctx.clock.now(),
    authorizedBy: actorOf(ctx),
  };
  const authority = input.authority
    ? await updateAuthority(ctx, input.authority, values)
    : (await ctx.tx.insert(peopleMovementAuthority).values({ id: newId(), organizationId: ctx.organization.id, movementId: input.movement.id, relationshipId: input.movement.relationshipId, ...values }).returning())[0]!;
  const movement = await updateMovement(ctx, input.movement, { state: 'authorized' });
  await scheduleExpiry(ctx, movement.id, input.expiresOn, input.timeZone);
  await recordAuditEvent(ctx, {
    action: 'people.movement.authorized',
    subject: auditSubject(movement.id, input.subject, movementKind),
    changes: [
      { table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: input.movement.state, to: 'authorized' }] },
      { table: peopleMovementAuthority, id: authority.id, fields: [peopleMovementAuthority.kind, peopleMovementAuthority.ref, peopleMovementAuthority.revision, peopleMovementAuthority.payloadHash, peopleMovementAuthority.expiresOn] },
    ],
  });
  return { movement, authority };
}

/**
 * Records, at submission, that the Movement's own Approval Case is to authorise it rather than
 * apply it (ADR 0082): the authority row in `requested`, with what it will cover. A Movement
 * submitted again without it loses a request it had.
 */
export async function requestOwnCaseAuthority(
  ctx: CommandContext,
  movement: MovementRow,
  input: { caseId: Id; noticeRegime: NoticeRegime } | null,
): Promise<void> {
  const existing = await findAuthority(ctx, movement.id, { lock: true });
  if (input === null) {
    if (existing?.state === 'requested') await ctx.tx.delete(peopleMovementAuthority).where(eq(peopleMovementAuthority.id, existing.id));
    return;
  }
  const payload = payloadOf(movement, input.noticeRegime);
  const values = {
    kind: MOVEMENT_CASE_KIND,
    ref: input.caseId,
    revision: null,
    state: 'requested' as const,
    covered: coveredPayload(payload),
    payloadHash: authorityPayloadHash(payload),
    expiresOn: null,
  };
  if (existing) {
    if (existing.state !== 'requested') throw refuse('domain_rule_violated', 'authority_present', null, { state: existing.state });
    await updateAuthority(ctx, existing, values);
    return;
  }
  await ctx.tx.insert(peopleMovementAuthority).values({ id: newId(), organizationId: ctx.organization.id, movementId: movement.id, relationshipId: movement.relationshipId, ...values });
}

/** The checks a submission asking its own case for the authority passes before the case is opened. */
export function checkOwnCaseRequest(movement: MovementRow, noticeRegime: NoticeRegime): void {
  if (movement.batchId !== null || movement.correctsMovementId !== null) throw refuse('domain_rule_violated', 'authority_type_not_covered', ['authority']);
  if (!(MOVEMENT_CASE_TYPES as readonly string[]).includes(movement.type)) throw refuse('domain_rule_violated', 'authority_type_not_covered', ['authority'], { kind: MOVEMENT_CASE_KIND });
  if (!(NOTICE_REGIMES as readonly string[]).includes(noticeRegime)) throw refuse('invalid_input', 'unknown_notice_regime', ['noticeRegime']);
  if (!movement.termination?.modality) throw refuse('invalid_input', 'modality_required', ['modality']);
  const issue = payloadIssue(payloadOf(movement, noticeRegime));
  if (issue) throw refuse('invalid_input', issue, ['payload']);
}

/**
 * At approval: when the Movement asked its own case for the authority, verifies it and makes the
 * Movement `authorized` instead of applying it (nothing is generated, asked or told). Returns
 * whether it did.
 */
export async function authorizeOnApproval(ctx: CommandContext, movement: MovementRow, subject: MovementSubject, timeZone: TimeZone): Promise<boolean> {
  const requested = await findAuthority(ctx, movement.id, { lock: true });
  if (requested?.state !== 'requested' || requested.ref === null) return false;
  const payload = payloadOf(movement, noticeRegimeOf(requested));
  const { finding, payloadHash } = await verifyAuthority(ctx, { kind: requested.kind, ref: requested.ref, payload, movementId: movement.id });
  const kind = kindOf(requested.kind);
  await markAuthorized(ctx, { movement, subject, timeZone, authority: requested, kind: requested.kind, ref: requested.ref, payload, finding, payloadHash, expiresOn: expiryOf(ctx, kind, null) });
  return true;
}

/** A request for the own case's authority on a Movement that will not be decided: it ends with it. */
export async function settleRequested(ctx: CommandContext, movementId: Id): Promise<void> {
  const requested = await findAuthority(ctx, movementId, { lock: true });
  if (requested?.state !== 'requested') return;
  await updateAuthority(ctx, requested, { state: 'withdrawn', settledAt: ctx.clock.now(), settledBy: actorOf(ctx), reason: 'The movement was not approved' });
}

/**
 * Ends an authority that will not be used: the row (`withdrawn`, `expired` or `stale`, with the
 * reason), the expiry due work, and `people.movementAuthority.ended.v1` for the module that holds
 * the record. The caller moves the Movement and records the audit event.
 */
export async function endAuthority(
  ctx: CommandContext,
  input: { authority: AuthorityRow; movement: MovementRow; subject: MovementSubject; outcome: Extract<AuthorityState, 'withdrawn' | 'expired' | 'stale'>; reason: string },
): Promise<AuthorityRow> {
  const ended = await updateAuthority(ctx, input.authority, { state: input.outcome, settledAt: ctx.clock.now(), settledBy: actorOf(ctx), reason: input.reason });
  await cancelExpiry(ctx, input.movement.id);
  await publish(ctx, movementAuthorityEnded, {
    subject: { kind: movementKind, id: input.movement.id },
    legalEntityId: input.subject.legalEntityId,
    data: {
      movementId: input.movement.id,
      relationshipId: input.subject.id,
      personId: input.subject.personId,
      legalEntityId: input.subject.legalEntityId,
      type: input.movement.type,
      kind: input.authority.kind,
      ref: input.authority.ref,
      outcome: input.outcome,
    },
  });
  return ended;
}

/** The authority was used: the Movement is applied. */
export async function markAuthorityApplied(ctx: CommandContext, authority: AuthorityRow): Promise<AuthorityRow> {
  await cancelExpiry(ctx, authority.movementId);
  return updateAuthority(ctx, authority, { state: 'applied', settledAt: ctx.clock.now(), settledBy: actorOf(ctx) });
}
