/**
 * The Offboarding Case and who may see it (ADR 0082).
 *
 * - `requestOffboarding(ctx, { relationshipId, modality, proposedLastDay, justification })`: the
 *   worker resigns (disclosed from the start), or the line manager asks for an employer's ending
 *   (undisclosed, on a Need-to-know List of the manager). The case is `requested` until HR opens it.
 * - `openOffboarding(ctx, { caseId } | { relationshipId, modality, … })`: HR takes a request into
 *   `planning` (joining its list), or opens a case of its own; the people area's termination step
 *   opens one through the hand-over (`openOffboardingFromPeople`).
 * - `addToNeedToKnow(ctx, { caseId, personId })`: a member adds someone by name; every change is
 *   audited and the person added is told, in neutral words.
 * - `withdrawOffboarding(ctx, { caseId, reason })`: before the Communication the termination's
 *   draft, request or authority is withdrawn and the Journey cancelled with reversal; after it, a
 *   future termination is cancelled (a withdrawn resignation or an accepted reconsideration).
 *
 * Hidden: an undisclosed case exists only for the members of its list who hold
 * `huvela.offboarding.undisclosed` through a Grant; everyone else gets `not_found`. A request the
 * manager made shows to HR holders of that capability as a neutral row without a name until one of
 * them opens it. One open case per relationship.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { linkedPersonOf, linkedUsersOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import {
  TERMINATION_INITIATORS, TERMINATION_MODALITIES, type TerminationInitiator, type TerminationModality, cancelMovement, endingStates, withdrawAuthorized, withdrawMovement,
} from '../../people';
import { cancelRun, findJourney } from '../engine/journeys';
import { journeysToday } from '../engine/kinds';
import { hrReaches, managesOn } from '../onboarding/standing';
import {
  type CaseState, MANAGER_MODALITIES, REASON_OF_MODALITY, REGIMES, type Regime, WORKER_MODALITIES, defaultRegime, isOpen, modalityOfReason,
  startsUndisclosed,
} from './domain/model';
import {
  OFFBOARDING_MANAGE, OFFBOARDING_REQUEST, OFFBOARDING_UNDISCLOSED, OFFBOARDING_VIEW, noPermission, notFound, offboardingCaseKind, offboardingPage, refuse,
} from './kinds';
import { needToKnowType } from './notices';
import { journeysNeedToKnow, journeysOffboardingCase } from './schema';

export type CaseRow = typeof journeysOffboardingCase.$inferSelect;

export const actorOf = (ctx: OperationContext): string | null => (ctx.actor.kind === 'user' ? ctx.actor.userId : null);

export const subjectOf = (row: Pick<CaseRow, 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
});

export const auditSubject = (row: Pick<CaseRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: offboardingCaseKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
});

export async function findCase(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CaseRow> {
  const query = ctx.tx.select().from(journeysOffboardingCase).where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('journeys_offboarding_case');
  return row;
}

export async function updateCase(ctx: CommandContext, row: CaseRow, values: Partial<CaseRow>): Promise<CaseRow> {
  const [after] = await ctx.tx.update(journeysOffboardingCase).set({ ...values, version: row.version + 1 })
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.id, row.id))).returning();
  return after!;
}

/** The open case of a relationship, if any. */
export async function openCaseOf(ctx: OperationContext, relationshipId: Id): Promise<CaseRow | null> {
  const rows = await ctx.tx.select().from(journeysOffboardingCase)
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.relationshipId, relationshipId)));
  return rows.find(row => isOpen(row.state)) ?? null;
}

// --------------------------------------------------------------------------------------------- the
// Need-to-know List

export type MemberRow = typeof journeysNeedToKnow.$inferSelect;

export async function membersOf(ctx: OperationContext, caseIds: readonly Id[]): Promise<MemberRow[]> {
  if (caseIds.length === 0) return [];
  return ctx.tx.select().from(journeysNeedToKnow)
    .where(and(eq(journeysNeedToKnow.organizationId, ctx.organization.id), inArray(journeysNeedToKnow.caseId, [...caseIds]), isNull(journeysNeedToKnow.removedAt)));
}

/** Who the viewer is, for the list: their Host User and their linked Person. */
export async function viewerOf(ctx: OperationContext): Promise<{ userId: string | null; personId: Id | null }> {
  return { userId: actorOf(ctx), personId: await linkedPersonOf(ctx) };
}

export const isMember = (members: readonly MemberRow[], viewer: { userId: string | null; personId: Id | null }): boolean =>
  members.some(member => (viewer.userId !== null && member.userId === viewer.userId) || (viewer.personId !== null && member.memberPersonId === viewer.personId));

/** Adds a member to a case's list (once), audited. */
export async function addMember(ctx: CommandContext, row: CaseRow, member: { userId: string | null; personId: Id | null }, options: { notify: boolean }): Promise<boolean> {
  if (member.userId === null && member.personId === null) return false;
  if (isMember(await membersOf(ctx, [row.id]), member)) return false;
  const [added] = await ctx.tx.insert(journeysNeedToKnow).values({
    organizationId: ctx.organization.id,
    caseId: row.id,
    ...subjectOf(row),
    userId: member.userId,
    memberPersonId: member.personId,
    addedBy: actorOf(ctx),
    addedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.need_to_know_added',
    subject: auditSubject(row),
    changes: [{ table: journeysNeedToKnow, id: added!.id, fields: [journeysNeedToKnow.userId, journeysNeedToKnow.memberPersonId] }],
  });
  if (options.notify) {
    const recipient = member.personId ? { personId: member.personId } : { userId: member.userId! };
    await emit(ctx, { type: needToKnowType, recipients: [recipient], subject: { kind: offboardingCaseKind, id: row.id }, key: `offboarding-need-to-know:${added!.id}` });
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// who sees a case

/**
 * Whether HR's `capability` reaches the case: through a Grant over its relationship and, while it
 * is undisclosed, through `huvela.offboarding.undisclosed` (Host Permission and Grant) and the list.
 */
export async function hrSees(ctx: OperationContext, row: CaseRow, capability: PermissionCode, members?: readonly MemberRow[]): Promise<boolean> {
  if (!(await hrReaches(ctx, { capability, subject: subjectOf(row), classes: ['employment'] }))) return false;
  if (row.disclosed) return true;
  if (!(await hrReaches(ctx, { capability: OFFBOARDING_UNDISCLOSED, subject: subjectOf(row), classes: ['employment'] }))) return false;
  return isMember(members ?? await membersOf(ctx, [row.id]), await viewerOf(ctx));
}

/** A case HR may act on with `capability`, locked; `not_found` when the viewer may not know it exists. */
export async function caseForHr(ctx: CommandContext, caseId: Id, capability: PermissionCode = OFFBOARDING_MANAGE): Promise<CaseRow> {
  if (!ctx.can(capability)) throw noPermission(capability);
  const row = await findCase(ctx, caseId, { lock: true });
  if (!(await hrSees(ctx, row, capability))) throw notFound('journeys_offboarding_case');
  return row;
}

// ---------------------------------------------------------------------------------------------
// starting a case

export interface Relationship {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly start: LocalDate;
  readonly kind: CaseRow['kind'];
}

async function relationshipOf(ctx: OperationContext, relationshipId: Id): Promise<Relationship> {
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) throw notFound('employment_relationship');
  if (employment.end !== null) throw refuse('domain_rule_violated', 'relationship_ending', ['relationshipId'], { end: employment.end });
  const [facts] = await relationshipFacts(ctx, { on: journeysToday(ctx), relationshipIds: [relationshipId] });
  return { relationshipId, personId: employment.personId, legalEntityId: employment.legalEntityId, start: employment.start, kind: facts?.kind ?? null };
}

function checkModality(modality: unknown): TerminationModality {
  if (!(TERMINATION_MODALITIES as readonly unknown[]).includes(modality)) throw refuse('invalid_input', 'unknown_modality', ['modality']);
  return modality as TerminationModality;
}

function checkText(value: string | null | undefined, field: string, max: number, required: boolean): string | null {
  const text = value?.trim() || null;
  const rule = field.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
  if (text === null && required) throw refuse('invalid_input', `${rule}_required`, [field]);
  if (text !== null && text.length > max) throw refuse('invalid_input', `${rule}_too_long`, [field], { max });
  return text;
}

const checkDay = (value: LocalDate | null | undefined, field: string): LocalDate | null => {
  if (value === null || value === undefined) return null;
  if (!LocalDate.is(value)) throw refuse('invalid_input', 'date', [field]);
  return value;
};

export async function insertCase(ctx: CommandContext, input: {
  id?: Id;
  relationship: Relationship;
  initiator: TerminationInitiator;
  modality: TerminationModality;
  reasonCode: string;
  regime: Regime;
  state: CaseState;
  proposedLastDay: LocalDate | null;
  justification: string | null;
  requestedByPersonId: Id | null;
}): Promise<CaseRow> {
  if (await openCaseOf(ctx, input.relationship.relationshipId)) throw refuse('domain_rule_violated', 'case_open', ['relationshipId']);
  const [row] = await ctx.tx.insert(journeysOffboardingCase).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    personId: input.relationship.personId,
    relationshipId: input.relationship.relationshipId,
    legalEntityId: input.relationship.legalEntityId,
    kind: input.relationship.kind,
    initiator: input.initiator,
    modality: input.modality,
    reasonCode: input.reasonCode,
    regime: input.regime,
    state: input.state,
    disclosed: !startsUndisclosed(input),
    proposedLastDay: input.proposedLastDay,
    justification: input.justification,
    requestedAt: input.state === 'requested' ? ctx.clock.now() : null,
    requestedBy: input.state === 'requested' ? actorOf(ctx) : null,
    requestedByPersonId: input.requestedByPersonId,
    openedBy: input.state === 'planning' ? actorOf(ctx) : null,
  }).returning();
  await recordAuditEvent(ctx, {
    action: input.state === 'requested' ? 'journeys.offboarding.requested' : 'journeys.offboarding.opened',
    subject: auditSubject(row!),
    changes: [{ table: journeysOffboardingCase, id: row!.id, fields: [journeysOffboardingCase.modality, journeysOffboardingCase.initiator, journeysOffboardingCase.state, journeysOffboardingCase.disclosed] }],
  });
  return row!;
}

export interface CaseChanged {
  readonly caseId: Id;
  readonly state: CaseState;
  readonly version: number;
}

export const caseChanged = (row: CaseRow): CaseChanged => ({ caseId: row.id, state: row.state, version: row.version });

export interface RequestOffboardingInput {
  readonly relationshipId: Id;
  readonly modality: TerminationModality;
  /** The last day the requester proposes. */
  readonly proposedLastDay?: LocalDate | null;
  /** Why; required of a manager, never shown to the worker. */
  readonly justification?: string | null;
}

/**
 * A worker resigns, or a line manager asks HR to end a report's relationship. The worker's case is
 * disclosed; the manager's is undisclosed, on a Need-to-know List of the manager, and names no
 * reason to anyone but HR. Refused for anyone else, a Modality the requester may not ask for, a
 * relationship that already ends or has an open case.
 */
export const requestOffboarding = defineCommand('journeys.requestOffboarding', async (ctx, input: RequestOffboardingInput): Promise<CaseChanged> => {
  if (!ctx.can(OFFBOARDING_REQUEST)) throw noPermission(OFFBOARDING_REQUEST);
  const modality = checkModality(input.modality);
  const proposedLastDay = checkDay(input.proposedLastDay, 'proposedLastDay');
  const relationship = await relationshipOf(ctx, input.relationshipId);
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) throw refuse('no_access', 'not_yours');
  const own = viewer === relationship.personId;
  const manager = !own && await managesOn(ctx, { personId: viewer, relationshipId: relationship.relationshipId, days: [journeysToday(ctx)] });
  if (!own && !manager) throw refuse('no_access', 'not_yours');
  const allowed: readonly TerminationModality[] = own ? WORKER_MODALITIES : MANAGER_MODALITIES;
  if (!allowed.includes(modality)) throw refuse('invalid_input', own ? 'worker_modality' : 'manager_modality', ['modality']);
  const justification = checkText(input.justification, 'justification', 2000, !own);
  const row = await insertCase(ctx, {
    relationship,
    initiator: own ? 'worker' : 'line_manager',
    modality,
    reasonCode: REASON_OF_MODALITY[modality],
    regime: defaultRegime(modality),
    state: 'requested',
    proposedLastDay,
    justification,
    requestedByPersonId: viewer,
  });
  if (!row.disclosed) await addMember(ctx, row, { userId: actorOf(ctx), personId: viewer }, { notify: false });
  return caseChanged(row);
});

export interface OpenOffboardingInput {
  /** A requested case to take into planning. */
  readonly caseId?: Id | null;
  /** Or a case of HR's own. */
  readonly relationshipId?: Id | null;
  readonly modality?: TerminationModality | null;
  /** A termination reason of the `people.movement_reason` Catalog; by default the one the Modality names. */
  readonly reasonCode?: string | null;
  /** Default `hr`. */
  readonly initiator?: TerminationInitiator | null;
  readonly regime?: Regime | null;
  readonly proposedLastDay?: LocalDate | null;
  readonly justification?: string | null;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

/** Opens a case of HR's own, for the command and the hand-over: the creator is the first member of an undisclosed case. */
export async function openOwnCase(ctx: CommandContext, input: OpenOffboardingInput & { relationshipId: Id; modality: TerminationModality }): Promise<CaseRow> {
  const modality = checkModality(input.modality);
  const initiator = input.initiator ?? 'hr';
  if (!(TERMINATION_INITIATORS as readonly string[]).includes(initiator)) throw refuse('invalid_input', 'unknown_initiator', ['initiator']);
  const regime = input.regime ?? defaultRegime(modality);
  if (!(REGIMES as readonly string[]).includes(regime)) throw refuse('invalid_input', 'unknown_regime', ['regime']);
  if (startsUndisclosed({ modality, initiator }) && !ctx.can(OFFBOARDING_UNDISCLOSED)) throw noPermission(OFFBOARDING_UNDISCLOSED);
  const relationship = await relationshipOf(ctx, input.relationshipId);
  if (!(await hrReaches(ctx, { capability: OFFBOARDING_MANAGE, subject: relationship, classes: ['employment'] }))) throw notFound('employment_relationship');
  const row = await insertCase(ctx, {
    ...(input.id ? { id: input.id } : {}),
    relationship,
    initiator,
    modality,
    reasonCode: checkText(input.reasonCode, 'reasonCode', 120, false) ?? REASON_OF_MODALITY[modality],
    regime,
    state: 'planning',
    proposedLastDay: checkDay(input.proposedLastDay, 'proposedLastDay'),
    justification: checkText(input.justification, 'justification', 2000, false),
    requestedByPersonId: null,
  });
  if (!row.disclosed) await addMember(ctx, row, await viewerOf(ctx), { notify: false });
  return row;
}

/**
 * HR opens an Offboarding Case: a requested one goes into `planning` (an undisclosed request adds
 * the HR member who opens it to its list), or HR opens one of its own in `planning`. An employer's
 * ending is undisclosed and needs `huvela.offboarding.undisclosed`.
 */
export const openOffboarding = defineCommand('journeys.openOffboarding', async (ctx, input: OpenOffboardingInput): Promise<CaseChanged> => {
  if (!ctx.can(OFFBOARDING_MANAGE)) throw noPermission(OFFBOARDING_MANAGE);
  if (input.caseId) {
    const row = await findCase(ctx, input.caseId, { lock: true });
    if (!(await hrReaches(ctx, { capability: OFFBOARDING_MANAGE, subject: subjectOf(row), classes: ['employment'] }))) throw notFound('journeys_offboarding_case');
    if (!row.disclosed && !(await hrReaches(ctx, { capability: OFFBOARDING_UNDISCLOSED, subject: subjectOf(row), classes: ['employment'] }))) throw notFound('journeys_offboarding_case');
    if (row.state !== 'requested') throw refuse('domain_rule_violated', 'case_not_requested', null, { state: row.state });
    ctx.expectVersion(row.version);
    if (!row.disclosed) await addMember(ctx, row, await viewerOf(ctx), { notify: false });
    const after = await updateCase(ctx, row, {
      state: 'planning',
      openedBy: actorOf(ctx),
      ...(input.reasonCode ? { reasonCode: checkText(input.reasonCode, 'reasonCode', 120, true)! } : {}),
      ...(input.regime ? { regime: input.regime } : {}),
    });
    await recordAuditEvent(ctx, {
      action: 'journeys.offboarding.opened',
      subject: auditSubject(row),
      changes: [{ table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: 'requested', to: 'planning' }] }],
    });
    return caseChanged(after);
  }
  if (!input.relationshipId) throw refuse('invalid_input', 'relationship_required', ['relationshipId']);
  if (!input.modality) throw refuse('invalid_input', 'modality_required', ['modality']);
  return caseChanged(await openOwnCase(ctx, { ...input, relationshipId: input.relationshipId, modality: input.modality }));
});

/** The people area's termination step, handed over: a case in `planning` with the last day and reason given. */
export async function openOffboardingFromPeople(ctx: CommandContext, input: { relationshipId: Id; lastDay: LocalDate; reasonCode: string }): Promise<{ caseId: Id; to: string }> {
  if (!ctx.can(OFFBOARDING_MANAGE)) throw noPermission(OFFBOARDING_MANAGE);
  const row = await openOwnCase(ctx, { relationshipId: input.relationshipId, modality: modalityOfReason(input.reasonCode), reasonCode: input.reasonCode, proposedLastDay: input.lastDay });
  return { caseId: row.id, to: offboardingPage(row.id) };
}

export interface NeedToKnowInput {
  readonly caseId: Id;
  /** The Person to add; their linked Host User is what lets them open the case. */
  readonly personId: Id;
}

/** A member adds someone to an undisclosed case's list; the person added is told in neutral words. Send the case's version. */
export const addToNeedToKnow = defineCommand('journeys.addToNeedToKnow', async (ctx, input: NeedToKnowInput): Promise<CaseChanged> => {
  const row = await caseForHr(ctx, input.caseId, OFFBOARDING_VIEW);
  ctx.expectVersion(row.version);
  if (row.disclosed) throw refuse('domain_rule_violated', 'case_disclosed');
  if (input.personId === row.personId) throw refuse('invalid_input', 'member_is_subject', ['personId']);
  const userId = (await linkedUsersOf(ctx, [input.personId])).get(input.personId) ?? null;
  const added = await addMember(ctx, row, { userId, personId: input.personId }, { notify: true });
  if (!added) throw refuse('domain_rule_violated', 'already_member', ['personId']);
  return caseChanged(await updateCase(ctx, row, {}));
});

// ---------------------------------------------------------------------------------------------
// withdrawal

export interface WithdrawOffboardingInput {
  readonly caseId: Id;
  readonly reason: string;
}

/** Ends what the case started in people and the engine, before or after the Communication. */
export async function unwind(ctx: CommandContext, row: CaseRow, reason: string): Promise<void> {
  if (row.movementId) {
    const state = (await endingStates(ctx, { movementIds: [row.movementId] })).get(row.movementId);
    if (state?.state === 'draft' || state?.state === 'pending' || state?.state === 'stale') await withdrawMovement(ctx, { movementId: row.movementId, reason });
    else if (state?.state === 'authorized') await withdrawAuthorized(ctx, { movementId: row.movementId, reason });
    else if (state?.state === 'applied') await cancelMovement(ctx, { movementId: row.movementId, reason });
  }
  if (row.journeyId) {
    const journey = await findJourney(ctx, row.journeyId, { lock: true });
    if (journey.state === 'proposed' || journey.state === 'open') await cancelRun(ctx, journey, reason);
  }
}

/**
 * Withdraws a case: before the Communication HR withdraws the termination (its draft, its request
 * or its authority) and the Journey is cancelled with reversal; after it, a withdrawn resignation
 * or an accepted reconsideration cancels the future termination (refused by the people area once
 * the last day has passed). Send the case's version.
 */
export const withdrawOffboarding = defineCommand('journeys.withdrawOffboarding', async (ctx, input: WithdrawOffboardingInput): Promise<CaseChanged> => {
  const row = await caseForHr(ctx, input.caseId);
  ctx.expectVersion(row.version);
  const reason = checkText(input.reason, 'reason', 1000, true)!;
  if (!isOpen(row.state)) throw refuse('domain_rule_violated', 'case_closed', null, { state: row.state });
  await unwind(ctx, row, reason);
  const after = await updateCase(ctx, row, { state: 'withdrawn', withdrawnAt: ctx.clock.now(), withdrawReason: reason });
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.withdrawn',
    subject: auditSubject(row),
    reason,
    changes: [{ table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: row.state, to: 'withdrawn' }] }],
  });
  return caseChanged(after);
});
