/**
 * Movements decided elsewhere (ADR 0175): created `authorized` from a Movement Authority another
 * record holds, applied later exactly as approved, withdrawn, or expired when unused.
 *
 * Access: none of these checks the actor's Grants. The verified authority is the permission: the
 * module holding the record (an Offboarding Case, a Decision Package, a Promotion Nomination)
 * calls them inside its own command, after its own access check on who decides, communicates or
 * releases. No route exposes them.
 */
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { DueWork } from '../../../../kernel/scheduler';
import { LocalDate } from '../../../../kernel/time';
import { type MovementOrigin, type MovementState, type MovementType, type TerminationFacts, terminationFacts } from '../../relationships/core/domain/movement-types';
import { movementKind, relationshipToday } from '../../relationships/core/kinds';
import { type MovementSubject, insertMovement } from '../../relationships/core/movements';
import { peopleMovement } from '../../relationships/core/schema';
import { applyNow, markStale, staleGroupsOf, unaskedReason } from './apply';
import {
  type AuthorityRow, endAuthority, expiryOf, findAuthority, kindOf, markAuthorityApplied, markAuthorized, updateAuthority, verifyAuthority,
} from './authority-store';
import { type AuthorityState, type AuthorizedPayload, WITHDRAWABLE_AUTHORITY_STATES, coversEffectiveDate, releaseRefusal } from './domain/authority';
import { generateMovementDocuments, requestMovementAcceptances, withdrawMovementAcceptances } from './documents';
import { checkReason, reviewProposal } from './engine';
import { checkOrigin, originOf } from './hooks';
import { refuse } from './errors';
import { type MovementRow, auditSubject, findMovement, subjectOf, updateMovement } from './rows';
import { peopleMovementAuthority } from './schema';

/** An Authorized Movement as the commands return it. */
export interface AuthorizedMovementView {
  readonly movementId: Id;
  readonly relationshipId: Id;
  readonly type: MovementType;
  readonly state: MovementState;
  readonly effectiveDate: LocalDate;
  /** The Movement's version, for `If-Match`. */
  readonly version: number;
  readonly authority: {
    readonly kind: string;
    readonly ref: string | null;
    readonly state: AuthorityState;
    /** The last day it may be used, while unused. */
    readonly expiresOn: LocalDate | null;
    readonly payloadHash: string;
  };
}

const viewOf = (movement: MovementRow, authority: AuthorityRow): AuthorizedMovementView => ({
  movementId: movement.id,
  relationshipId: movement.relationshipId,
  type: movement.type,
  state: movement.state,
  effectiveDate: movement.effectiveDate,
  version: movement.version,
  authority: { kind: authority.kind, ref: authority.ref, state: authority.state, expiresOn: authority.expiresOn, payloadHash: authority.payloadHash },
});

/** The status a termination writes and a reinstatement removes: the type decides it, never the payload. */
function proposedOf(payload: AuthorizedPayload): Readonly<Record<string, unknown>> {
  if (payload.type === 'termination') return { status: { status: 'ended' } };
  if (payload.type === 'reinstatement') return { status: { status: 'active' } };
  return payload.changes;
}

/** Refuses a proposal with errors (fact groups, the pack's review, the engine's rules, the guards of its type); returns the validation. */
async function reviewed(
  ctx: CommandContext,
  input: {
    subject: MovementSubject;
    type: MovementType;
    effectiveDate: LocalDate;
    proposed: Readonly<Record<string, unknown>>;
    reasonCode: string | null;
    origin: MovementOrigin | null;
    termination: TerminationFacts | null;
  },
) {
  const { validated, findings } = await reviewProposal(ctx, input);
  const errors = findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw refuse('domain_rule_violated', 'movement_has_findings', [errors[0]!.group, ...errors[0]!.field], { count: errors.length });
  return validated;
}

export interface AuthorizeMovementInput {
  /** What the authority approved: one Movement about one relationship. */
  readonly payload: AuthorizedPayload;
  /** The registered kind and the kind's reference to the record that decided it. */
  readonly authority: { readonly kind: string; readonly ref: string };
  /** The last day it may be used; default, the kind's period from today. */
  readonly expiresOn?: LocalDate | null;
  /** The caller's own record the Movement comes from (`{ area, ref }`), which the guards of its type read. */
  readonly origin?: MovementOrigin | null;
}

/**
 * Creates a Movement `authorized` from an authority another record holds (ADR 0175): the kind's
 * verifier proves the record is in this Organization, about the same relationship, resolved at an
 * immutable revision, allowed to authorise the type and never used, and that it covers exactly
 * this payload (`authorityPayloadHash`). The Movement is validated like a proposal (fact groups,
 * the pack's review, the engine's rules; errors refuse it) and is based on what is in force now.
 * Nothing is written to the facts, no Document or Acceptance is asked and nobody is told until it
 * is released by `applyAuthorized`. An unused authority expires the day after its last day.
 */
export const authorizeMovement = defineCommand('people.authorizeMovement', async (ctx, input: AuthorizeMovementInput): Promise<AuthorizedMovementView> => {
  const { payload } = input;
  const { relationship, subject, timeZone } = await subjectOf(ctx, payload.relationshipId, { lock: true });
  if (relationship.recordState !== 'confirmed') throw refuse('domain_rule_violated', 'relationship_not_confirmed');
  const kind = kindOf(input.authority.kind);
  const { finding, payloadHash } = await verifyAuthority(ctx, { kind: input.authority.kind, ref: input.authority.ref, payload, movementId: null });
  const effectiveDate = LocalDate.parse(payload.effectiveDate);
  const reasonCode = await checkReason(ctx, payload.reasonCode, relationship.legalEntityId, effectiveDate);
  const expiresOn = expiryOf(ctx, kind, input.expiresOn);
  const origin = checkOrigin(input.origin);
  const termination = payload.type === 'termination' ? terminationFacts({ modality: payload.termination?.modality ?? null }, reasonCode) : null;
  const validated = await reviewed(ctx, { subject, type: payload.type, effectiveDate, proposed: proposedOf(payload), reasonCode, origin, termination });
  const drafted = await insertMovement(ctx, { subject, type: payload.type, reasonCode, effectiveDate, validated, origin, termination });
  const { movement, authority } = await markAuthorized(ctx, {
    movement: drafted, subject, timeZone, authority: null, kind: input.authority.kind, ref: input.authority.ref, payload, finding, payloadHash, expiresOn,
  });
  return viewOf(movement, authority);
});

/** The Movement and its authority, both locked, or the typed refusal for a Movement without one. */
async function lockAuthorized(ctx: CommandContext, movementId: Id): Promise<{ movement: MovementRow; authority: AuthorityRow }> {
  const movement = await findMovement(ctx, movementId, { lock: true });
  const authority = await findAuthority(ctx, movementId, { lock: true });
  if (!authority || authority.state === 'requested') throw refuse('domain_rule_violated', 'not_authorized', null, { state: movement.state });
  return { movement, authority };
}

export interface ApplyAuthorizedInput {
  readonly movementId: Id;
  /**
   * For a termination, the day it takes effect as the pack derived it at the Communication (the
   * day after the last day worked); the authority does not cover it. Refused for any other type,
   * whose effective date the authority covers.
   */
  readonly effectiveDate?: LocalDate | null;
}

/**
 * Releases an Authorized Movement (ADR 0175): the authority is verified again (still resolved, at
 * the revision it was authorised at), a termination takes the date of its Communication, the stale
 * check runs (changed: the Movement goes back to its author as `stale` and its authority ends,
 * nothing is written), then the pack's review (errors refuse the release), the Documents and the
 * Acceptances the pack requires (a blocking one keeps it `authorized`, releasing, until it is
 * given), and the facts are written as for any approved Movement: future-dated when ahead, Period
 * Impacts when past, the person told and `people.movement.applied.v1` published. Per Movement;
 * releasing one already applied or still waiting changes nothing.
 */
export const applyAuthorized = defineCommand('people.applyAuthorized', async (ctx, input: ApplyAuthorizedInput): Promise<AuthorizedMovementView> => {
  let { movement, authority } = await lockAuthorized(ctx, input.movementId);
  const refusal = releaseRefusal(authority.state);
  if (refusal) throw refuse('domain_rule_violated', refusal, null, { state: authority.state });
  const { subject } = await subjectOf(ctx, movement.relationshipId, { lock: true });
  if (authority.state !== 'authorized') {
    await recordAuditEvent(ctx, {
      action: 'people.movement.release_repeated',
      subject: auditSubject(movement.id, subject, movementKind),
      reason: authority.state === 'applied' ? 'Already applied under its authority' : 'Waiting for an Acceptance',
    });
    return viewOf(movement, authority);
  }

  const finding = await kindOf(authority.kind).verify(ctx, { ref: authority.ref ?? '' });
  if (!finding?.resolved) throw refuse('domain_rule_violated', 'authority_not_resolved', ['authority']);
  if (finding.revision !== authority.revision) throw refuse('domain_rule_violated', 'authority_revision_changed', ['authority'], { kind: authority.kind });

  const requested = input.effectiveDate ? LocalDate.parse(input.effectiveDate) : null;
  if (requested && requested !== movement.effectiveDate) {
    if (coversEffectiveDate(movement.type)) throw refuse('invalid_input', 'effective_date_covered', ['effectiveDate']);
    movement = await updateMovement(ctx, movement, { effectiveDate: requested });
  }

  const stale = await staleGroupsOf(ctx, movement, subject);
  if (stale.length > 0) {
    const reason = `Changed since it was authorised: ${stale.join(', ')}`;
    const after = await markStale(ctx, movement, subject, stale);
    authority = await endAuthority(ctx, { authority, movement, subject, outcome: 'stale', reason });
    return viewOf(after, authority);
  }

  const validated = await reviewed(ctx, {
    subject,
    type: movement.type,
    effectiveDate: movement.effectiveDate,
    proposed: movement.changes as Readonly<Record<string, unknown>>,
    reasonCode: movement.reasonCode,
    origin: originOf(movement),
    termination: movement.termination,
  });
  movement = await updateMovement(ctx, movement, { review: validated.review, pins: [...validated.review.used] });
  const documents = await generateMovementDocuments(ctx, movement, subject);
  const { waiting, missing } = await requestMovementAcceptances(ctx, movement, subject, documents);
  if (waiting) {
    authority = await updateAuthority(ctx, authority, { state: 'releasing' });
    await recordAuditEvent(ctx, {
      action: 'people.movement.awaiting_acceptance',
      subject: auditSubject(movement.id, subject, movementKind),
      ...(missing.length > 0 ? { reason: unaskedReason(missing) } : {}),
      changes: [{ table: peopleMovementAuthority, id: authority.id, fields: [{ column: peopleMovementAuthority.state, from: 'authorized', to: 'releasing' }] }],
    });
    return viewOf(movement, authority);
  }
  const applied = await applyNow(ctx, movement);
  authority = await markAuthorityApplied(ctx, authority);
  await recordAuditEvent(ctx, {
    action: 'people.movement.authority_used',
    subject: auditSubject(movement.id, subject, movementKind),
    changes: [{ table: peopleMovementAuthority, id: authority.id, fields: [{ column: peopleMovementAuthority.state, from: 'authorized', to: 'applied' }] }],
  });
  return viewOf(applied, authority);
});

export interface WithdrawAuthorizedInput {
  readonly movementId: Id;
  /** Why it will not be applied; required. */
  readonly reason: string;
}

/**
 * Withdraws an Authorized Movement before it is applied (ADR 0175): the Movement becomes
 * `withdrawn`, its authority ends unused, what it asked of the person is withdrawn, and
 * `people.movementAuthority.ended.v1` tells the module holding the record. Only this Movement:
 * the other Movements of the same package keep theirs. Send the Movement's version.
 */
export const withdrawAuthorized = defineCommand('people.withdrawAuthorized', async (ctx, input: WithdrawAuthorizedInput): Promise<AuthorizedMovementView> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const { movement, authority } = await lockAuthorized(ctx, input.movementId);
  ctx.expectVersion(movement.version);
  if (!(WITHDRAWABLE_AUTHORITY_STATES as readonly string[]).includes(authority.state)) throw refuse('domain_rule_violated', `authority_${authority.state}`, null, { state: authority.state });
  const { subject } = await subjectOf(ctx, movement.relationshipId);
  const withdrawn = await settle(ctx, { movement, authority, subject, outcome: 'withdrawn', reason });
  await withdrawMovementAcceptances(ctx, movement.id, reason);
  return withdrawn;
});

/** Ends an unused authority and withdraws its Movement, with the audit event. */
async function settle(
  ctx: CommandContext,
  input: { movement: MovementRow; authority: AuthorityRow; subject: MovementSubject; outcome: 'withdrawn' | 'expired'; reason: string },
): Promise<AuthorizedMovementView> {
  const { movement, subject } = input;
  const after = movement.state === 'authorized' ? await updateMovement(ctx, movement, { state: 'withdrawn' }) : movement;
  const authority = await endAuthority(ctx, { authority: input.authority, movement, subject, outcome: input.outcome, reason: input.reason });
  await recordAuditEvent(ctx, {
    action: input.outcome === 'expired' ? 'people.movement.authority_expired' : 'people.movement.authority_withdrawn',
    subject: auditSubject(movement.id, subject, movementKind),
    reason: input.reason,
    changes: [
      { table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: movement.state, to: after.state }] },
      { table: peopleMovementAuthority, id: authority.id, fields: [{ column: peopleMovementAuthority.state, from: input.authority.state, to: input.outcome }] },
    ],
  });
  return viewOf(after, authority);
}

/**
 * The due work of `people.movementAuthorityExpiry`: an authority still unused after its last day
 * expires, and its Movement is withdrawn (it returns to the module that holds the record, through
 * `people.movementAuthority.ended.v1`). Idempotent: one released, withdrawn or given a later last
 * day is left alone.
 */
export async function onAuthorityExpiry(ctx: CommandContext, work: DueWork<{ movementId: Id; expiresOn: LocalDate }>): Promise<void> {
  const authority = await findAuthority(ctx, work.payload.movementId, { lock: true });
  if (authority?.state !== 'authorized' || authority.expiresOn === null) return;
  if (authority.expiresOn !== work.payload.expiresOn || LocalDate.compare(authority.expiresOn, relationshipToday(ctx)) >= 0) return;
  const movement = await findMovement(ctx, authority.movementId, { lock: true });
  const { subject } = await subjectOf(ctx, movement.relationshipId);
  await settle(ctx, { movement, authority, subject, outcome: 'expired', reason: `Not used by ${authority.expiresOn}` });
}
