/**
 * Ending a relationship and reopening it (ADR 0014 item 5; ADR 0015 item 5): the `termination` and
 * `reinstatement` Movements as dated facts, drafted here and then submitted, decided, applied,
 * withdrawn and cancelled by the Movement engine, like every Movement.
 *
 * - A termination names the last day worked (inclusive). Its Movement takes effect on the day after,
 *   when it writes `ended`; until then the relationship is active, so a future last day changes
 *   nothing today. A past last day is retroactive: the status write raises the Period Impacts.
 * - An applied termination whose last day has not passed is cancelled through the engine's
 *   `cancelMovement`: its future status row is cancelled and the relationship is open-ended again.
 * - A reinstatement writes `active` from the day after the last day: the end is removed and the
 *   ended row stays in history, as what was believed before. The relationship, its Registration
 *   Number and its facts are the same; nothing is copied.
 * - What follows an applied end (the term watch stopped, the personnel record's purpose ended now
 *   or on the day after) and a reopening runs as a reaction to `people.movement.applied.v1` and
 *   `people.movement.cancelled.v1`, whatever path applied it. The management group tells the
 *   manager when the reporting line the end closes ends.
 *
 * Nothing ends a relationship by itself: a term reaching its planned end is due work and a
 * worklist, never an action.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { catalogItems } from '../../../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { NoticeRegime } from '../../movements/engine/domain/authority';
import { submitDraft } from '../../movements/engine/engine';
import { checkOrigin, originOf } from '../../movements/engine/hooks';
import { subjectOf } from '../../movements/engine/rows';
import { authorizeAboutRelationship } from '../core/access';
import { movementReason } from '../core/catalogs';
import {
  type MovementOrigin, type ProtectionOutcome, REASON_CLASSES, type TerminationFacts, type TerminationInitiator, type TerminationModality, terminationFacts,
  unknownTerminationFact,
} from '../core/domain/movement-types';
import { type HandoverView, handedOver, handoverUnavailable } from '../core/handover';
import { relationshipKind, relationshipToday } from '../core/kinds';
import { journeyHandover } from '../core/ports';
import { type MovementFinding, type MovementRow, insertMovement, validateMovement } from '../core/movements';
import { type RelationshipRow, findRelationship, updateRelationship } from '../core/rows';
import { peopleMovement, peopleRelationship } from '../core/schema';
import { stopWatchingTerm } from '../core/work';
import { TERMINATION_REASONS, endedFrom, lastDayOf, reinstatementIssue, terminationIssue } from './domain/chains';
import { refuse } from './errors';
import { afterEnd, afterResume } from './purpose';

/** The Movement types this file drafts. */
export const ENDING_TYPES = ['termination', 'reinstatement'] as const;
export type EndingType = (typeof ENDING_TYPES)[number];

/** The states of a Movement not settled yet (an authorized termination waits for its release). */
const OPEN_STATES = ['draft', 'pending', 'authorized', 'stale'] as const;

/** Who drafts a termination or a reinstatement: HR (`huvela.movements.manage` over the relationship, with `employment`). */
export const authorizeEnding = (ctx: OperationContext, relationship: RelationshipRow) =>
  authorizeAboutRelationship(ctx, { capability: 'huvela.movements.manage', relationship, classes: ['employment'] });

/** The termination or reinstatement of a relationship not settled yet, if any. */
export async function openEnding(ctx: OperationContext, relationshipId: Id): Promise<MovementRow | null> {
  const [row] = await ctx.tx.select().from(peopleMovement)
    .where(and(
      eq(peopleMovement.organizationId, ctx.organization.id),
      eq(peopleMovement.relationshipId, relationshipId),
      inArray(peopleMovement.type, [...ENDING_TYPES]),
      inArray(peopleMovement.state, [...OPEN_STATES]),
    ))
    .limit(1);
  return row ?? null;
}

/** Whether a relationship that is not cancelled follows this one: then its end stays (a reinstatement would overlap it). */
async function hasSuccessor(ctx: OperationContext, relationshipId: Id): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.predecessorRelationshipId, relationshipId),
      ne(peopleRelationship.recordState, 'cancelled'),
    ))
    .limit(1);
  return row !== undefined;
}

/** The reason codes a termination offers: the termination starter items and the Organization's own items, never the reason classes of other Movements. */
export async function terminationReasonCodes(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<string[]> {
  const offered = await catalogItems(ctx, { kind: movementReason.key, on, legalEntityId });
  return offered.items
    .filter(item => (TERMINATION_REASONS as readonly string[]).includes(item.code) || !(REASON_CLASSES as readonly string[]).includes(item.code))
    .map(item => item.code);
}

async function checkReason(ctx: OperationContext, input: { code: string | null | undefined; legalEntityId: Id; on: LocalDate; termination: boolean }): Promise<string | null> {
  const reason = input.code?.trim() || null;
  if (reason === null) {
    if (input.termination) throw refuse('invalid_input', 'reason_required', ['reasonCode']);
    return null;
  }
  const offered = input.termination
    ? await terminationReasonCodes(ctx, input.legalEntityId, input.on)
    : (await catalogItems(ctx, { kind: movementReason.key, on: input.on, legalEntityId: input.legalEntityId })).items.map(item => item.code);
  if (!offered.includes(reason)) throw refuse('invalid_input', 'unknown_reason', ['reasonCode']);
  return reason;
}

/** A termination or reinstatement as the commands return it. */
export interface EndingView {
  readonly movementId: Id;
  readonly relationshipId: Id;
  readonly type: EndingType;
  readonly state: MovementRow['state'];
  /** A termination's last day worked (inclusive); `null` for a reinstatement. */
  readonly lastDay: LocalDate | null;
  /** The day the Movement takes effect: the day after the last day. */
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string | null;
  readonly approvalCaseId: Id | null;
  /** The record of another area it was proposed from (an Offboarding Case), if any. */
  readonly origin: MovementOrigin | null;
  /** A termination's route facts (Modality, initiator, protection); `null` for a reinstatement. */
  readonly termination: TerminationFacts | null;
  readonly findings: readonly MovementFinding[];
  /** The Movement's version, for the engine's withdraw and cancel (`If-Match`). */
  readonly version: number;
  /** The relationship's version after the command, for the next `If-Match` on it. */
  readonly relationshipVersion: number;
}

type ViewedMovement = Pick<MovementRow, 'id' | 'relationshipId' | 'type' | 'state' | 'effectiveDate' | 'reasonCode' | 'approvalCaseId' | 'originArea' | 'originRef' | 'termination' | 'version'>;

const viewOf = (movement: ViewedMovement, relationshipVersion: number, findings: readonly MovementFinding[]): EndingView => ({
  movementId: movement.id,
  relationshipId: movement.relationshipId,
  type: movement.type === 'termination' ? 'termination' : 'reinstatement',
  state: movement.state,
  lastDay: movement.type === 'termination' ? lastDayOf(movement.effectiveDate) : null,
  effectiveDate: movement.effectiveDate,
  reasonCode: movement.reasonCode,
  approvalCaseId: movement.approvalCaseId,
  origin: originOf(movement),
  termination: movement.type === 'termination' ? movement.termination ?? terminationFacts({}, movement.reasonCode) : null,
  findings,
  version: movement.version,
  relationshipVersion,
});

/**
 * Drafts a termination or reinstatement of a relationship whose change the caller authorized and
 * whose date and reason it checked (the commands below; the demo, whose reasons come from the
 * story): the Movement with its validated status and the pack's review, in `draft`. The caller
 * submits or applies it.
 */
export async function draftEnding(
  ctx: CommandContext,
  row: RelationshipRow,
  input: {
    type: EndingType;
    effectiveDate: LocalDate;
    reasonCode: string | null;
    movementId?: Id | null;
    origin?: MovementOrigin | null;
    termination?: TerminationFacts | null;
  },
): Promise<{ movement: MovementRow; findings: readonly MovementFinding[] }> {
  if (await openEnding(ctx, row.id)) throw refuse('domain_rule_violated', 'ending_pending');
  const { subject } = await subjectOf(ctx, row.id);
  const status = input.type === 'termination' ? 'ended' : 'active';
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate: input.effectiveDate, proposed: { status: { status } } });
  const movement = await insertMovement(ctx, {
    id: input.movementId ?? null,
    subject,
    type: input.type,
    reasonCode: input.reasonCode,
    effectiveDate: input.effectiveDate,
    validated,
    origin: input.origin ?? null,
    termination: input.type === 'termination' ? input.termination ?? terminationFacts({}, input.reasonCode) : null,
  });
  return { movement, findings: validated.findings };
}

// ---------------------------------------------------------------------------------------------
// termination

export interface RequestTerminationInput {
  readonly relationshipId: Id;
  /** The last day worked, inclusive. It may be in the past (retroactive) or the future. */
  readonly lastDay: LocalDate;
  /** A termination reason of the `people.movement_reason` Catalog; required. */
  readonly reasonCode: string;
  /** How it ends; not given, the Modality its reason names (a dismissal without cause: `dismissal`), if any. */
  readonly modality?: TerminationModality | null;
  /** Who started it; not given, unknown. */
  readonly initiator?: TerminationInitiator | null;
  /** The strongest outcome of the current Dismissal Assessment; not given, `unknown`. */
  readonly protection?: ProtectionOutcome | null;
  /**
   * The record of another area it is proposed from (`{ area: 'journeys', ref: <Offboarding Case> }`),
   * which the guards of `termination` read. Passed in process by that area, never by the route.
   */
  readonly origin?: MovementOrigin | null;
  /**
   * Its Approval Case authorises the termination rather than applying it (ADR 0082): once approved
   * it is `authorized`, applied by `applyAuthorized` when the Communication is recorded. The
   * authority covers its reason, its `modality` (required then) and this notice regime.
   */
  readonly authorizeOnApproval?: { readonly noticeRegime: NoticeRegime } | null;
}

/**
 * Drafts the termination Movement (it writes `ended` from the day after the last day) and submits
 * it to its Approval Route (`people.termination`, HR by default). Refused for a relationship that
 * is not confirmed or already ends, a last day before the start, a termination or reinstatement
 * already open, or findings of the validation, the pack's review or a guard of `termination`
 * (journeys: an Offboarding Case with a current assessment). Its `modality`, `initiator` and
 * `protection` are the facts its route conditions read. Send the relationship's version.
 */
export const requestTermination = defineCommand('people.requestTermination', async (ctx, input: RequestTerminationInput): Promise<EndingView> => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeEnding(ctx, row);
  ctx.expectVersion(row.version);
  const { movement } = await draftTermination(ctx, row, input);
  return submitEnding(ctx, row, movement, input.authorizeOnApproval ?? null);
});

/** What `proposeTermination` drafts: a termination as `requestTermination` takes it, without its submission. */
export type ProposeTerminationInput = Omit<RequestTerminationInput, 'authorizeOnApproval'>;

/**
 * Drafts the termination Movement without submitting it: the Offboarding Case of `journeys` plans
 * an ending before it is decided, so its Movement waits in `draft` with its findings (the guards of
 * `termination` among them) until the case submits it with `submitMovement`. The same rules as
 * `requestTermination`; one ending open at a time, so a new plan withdraws the old draft first
 * (`withdrawMovement`). Passed in process by that area, never by a route.
 */
export const proposeTermination = defineCommand('people.proposeTermination', async (ctx, input: ProposeTerminationInput): Promise<EndingView> => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeEnding(ctx, row);
  const { movement, findings } = await draftTermination(ctx, row, input);
  const touched = await updateRelationship(ctx, row, {});
  return viewOf(movement, touched.version, findings);
});

/** Where a termination or reinstatement Movement stands, for the area that holds its origin record. */
export interface EndingState {
  readonly movementId: Id;
  readonly state: MovementRow['state'];
  readonly protection: ProtectionOutcome | null;
  readonly modality: TerminationModality | null;
  readonly effectiveDate: LocalDate;
  readonly approvalCaseId: Id | null;
  readonly version: number;
}

/**
 * The state of ending Movements by id, for the area whose record a Movement was proposed from
 * (`journeys`' Offboarding Case follows its termination through `pending`, `authorized`, `applied`,
 * `rejected`, `withdrawn` or `stale`). Not an access-checked read: the calling area decides access
 * for its own record. Movements of other types or Organizations are left out.
 */
export const endingStates = defineQuery('people.endingStates', async (ctx, input: { movementIds: readonly Id[] }): Promise<ReadonlyMap<Id, EndingState>> => {
  if (input.movementIds.length === 0) return new Map();
  const rows = await ctx.tx.select({
    id: peopleMovement.id, state: peopleMovement.state, effectiveDate: peopleMovement.effectiveDate, approvalCaseId: peopleMovement.approvalCaseId, version: peopleMovement.version,
    termination: peopleMovement.termination,
  }).from(peopleMovement)
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), inArray(peopleMovement.id, [...input.movementIds]), inArray(peopleMovement.type, [...ENDING_TYPES])));
  return new Map(rows.map(row => [row.id, {
    movementId: row.id, state: row.state, protection: row.termination?.protection ?? null, modality: row.termination?.modality ?? null,
    effectiveDate: row.effectiveDate, approvalCaseId: row.approvalCaseId, version: row.version,
  }]));
});

/**
 * The termination step handed over to `journeys`: when `journeys` registered the hand-over, the
 * step's last day and reason open an Offboarding Case there instead of the termination Movement;
 * the case plans the ending and submits the Movement once it is decided. The same checks as
 * `requestTermination` run first (who may, a confirmed relationship that does not end yet, a last
 * day on or after the start, a termination reason, no ending already open). Send the relationship's
 * version.
 */
export const handOverTermination = defineCommand('people.handOverTermination', async (ctx, input: Pick<RequestTerminationInput, 'relationshipId' | 'lastDay' | 'reasonCode'>): Promise<HandoverView> => {
  const handover = journeyHandover();
  if (!handover?.openOffboarding) throw handoverUnavailable();
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeEnding(ctx, row);
  ctx.expectVersion(row.version);
  const lastDay = LocalDate.parse(input.lastDay);
  const issue = terminationIssue({ recordState: row.recordState, start: row.startDate, end: row.endDate }, lastDay);
  if (issue) throw refuse('domain_rule_violated', issue, issue === 'last_day_before_start' ? ['lastDay'] : null, { start: row.startDate });
  if (await openEnding(ctx, row.id)) throw refuse('domain_rule_violated', 'ending_pending');
  const reasonCode = await checkReason(ctx, { code: input.reasonCode, legalEntityId: row.legalEntityId, on: lastDay, termination: true });
  if (reasonCode === null) throw refuse('invalid_input', 'reason_required', ['reasonCode']);
  const opened = handedOver(await handover.openOffboarding(ctx, { relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId, lastDay, reasonCode }));
  await recordAuditEvent(ctx, {
    action: 'people.relationship.offboarding_handed_over',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
  });
  return opened;
});

/**
 * Drafts a termination for a relationship the caller authorized (the command above, a transfer, the
 * demo): the rules of the last day, the reason, then the Movement in `draft`.
 */
export async function draftTermination(
  ctx: CommandContext,
  row: RelationshipRow,
  input: {
    readonly lastDay: LocalDate;
    readonly reasonCode: string | null | undefined;
    readonly movementId?: Id | null;
    readonly modality?: TerminationModality | null;
    readonly initiator?: TerminationInitiator | null;
    readonly protection?: ProtectionOutcome | null;
    readonly origin?: MovementOrigin | null;
  },
): Promise<{ movement: MovementRow; findings: readonly MovementFinding[] }> {
  const lastDay = LocalDate.parse(input.lastDay);
  const issue = terminationIssue({ recordState: row.recordState, start: row.startDate, end: row.endDate }, lastDay);
  if (issue) throw refuse('domain_rule_violated', issue, issue === 'last_day_before_start' ? ['lastDay'] : null, { start: row.startDate });
  const reasonCode = await checkReason(ctx, { code: input.reasonCode, legalEntityId: row.legalEntityId, on: lastDay, termination: true });
  const unknown = unknownTerminationFact(input);
  if (unknown) throw refuse('invalid_input', 'unknown_termination_fact', [unknown]);
  const origin = checkOrigin(input.origin);
  const termination = terminationFacts(input, reasonCode);
  return draftEnding(ctx, row, { type: 'termination', effectiveDate: endedFrom(lastDay), reasonCode, movementId: input.movementId ?? null, origin, termination });
}

// ---------------------------------------------------------------------------------------------
// reinstatement

export interface RequestReinstatementInput {
  readonly relationshipId: Id;
  /** A code of the `people.movement_reason` Catalog (a court order, an agreement); optional. */
  readonly reasonCode?: string | null;
}

/**
 * Drafts the reinstatement Movement of an ended relationship (it writes `active` from the day after
 * the last day, removing the end) and submits it to its Approval Route (`people.reinstatement`, HR
 * by default). The same relationship and Registration Number continue. A termination whose last day
 * has not passed is cancelled instead. Send the relationship's version.
 */
export const requestReinstatement = defineCommand('people.requestReinstatement', async (ctx, input: RequestReinstatementInput): Promise<EndingView> => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeEnding(ctx, row);
  ctx.expectVersion(row.version);
  const issue = reinstatementIssue({ recordState: row.recordState, start: row.startDate, end: row.endDate }, relationshipToday(ctx));
  if (issue || row.endDate === null) throw refuse('domain_rule_violated', issue ?? 'not_ended');
  if (await hasSuccessor(ctx, row.id)) throw refuse('domain_rule_violated', 'has_successor');
  const effectiveDate = endedFrom(row.endDate);
  const reasonCode = await checkReason(ctx, { code: input.reasonCode, legalEntityId: row.legalEntityId, on: effectiveDate, termination: false });
  const { movement } = await draftEnding(ctx, row, { type: 'reinstatement', effectiveDate, reasonCode });
  return submitEnding(ctx, row, movement);
});

/** Submits a drafted ending through the engine (revalidation, the Approval Case, `pending`) and raises the relationship's version. */
async function submitEnding(ctx: CommandContext, row: RelationshipRow, movement: MovementRow, authorizeOnApproval: { readonly noticeRegime: NoticeRegime } | null = null): Promise<EndingView> {
  const { subject } = await subjectOf(ctx, row.id);
  const submitted = await submitDraft(ctx, movement, subject, null, { authorizeOnApproval });
  const touched = await updateRelationship(ctx, row, {});
  return viewOf({ ...submitted, originArea: movement.originArea, originRef: movement.originRef, termination: movement.termination }, touched.version, submitted.findings);
}

// ---------------------------------------------------------------------------------------------
// what follows an applied end, a reinstatement and a cancelled end

/** The data of `people.movement.applied.v1` and `people.movement.cancelled.v1` the reactions read. */
interface EndingEvent {
  readonly movementId: Id;
  readonly relationshipId: Id;
  readonly type: string;
  readonly effectiveDate: LocalDate;
  readonly correctsMovementId?: Id | null;
}

/**
 * After a termination or reinstatement was applied (`people.movement.applied.v1`), whatever applied
 * it: an end stops the term watch and ends the personnel record's purpose (now,
 * or on the day after a future last day); a reinstatement resumes it. A Correction changes nothing
 * here. Idempotent.
 */
export async function onEndingApplied(ctx: CommandContext, event: EndingEvent): Promise<void> {
  if (event.correctsMovementId) return;
  if (event.type !== 'termination' && event.type !== 'reinstatement') return;
  const row = await findRelationship(ctx, event.relationshipId);
  if (event.type === 'reinstatement') {
    await afterResume(ctx, row);
    return;
  }
  const lastDay = lastDayOf(event.effectiveDate);
  await stopWatchingTerm(ctx, row.id);
  await afterEnd(ctx, row, lastDay);
}

/** After a future termination was cancelled (`people.movement.cancelled.v1`): no end is pending any more. Idempotent. */
export async function onEndingCancelled(ctx: CommandContext, event: EndingEvent): Promise<void> {
  if (event.type !== 'termination') return;
  await afterResume(ctx, await findRelationship(ctx, event.relationshipId));
}
