/**
 * A transfer between Legal Entities of the group (ADR 0014 item 5; ADR 0004): a relationship
 * belongs to one Legal Entity for life, so moving a person is the end of one relationship and the
 * start of another, linked as a `group_transfer`, decided once.
 *
 * - One command drafts both Movements: the origin's termination (last day: the day before the
 *   start) and the destination's relationship with its hire, pre-filled from the origin's current
 *   facts as new values that the destination's groups and pack validate. History is never copied.
 * - One Approval Case decides both: HR of the origin and HR of the destination, quorum all. Its
 *   effect applies the termination and confirms the destination (a new Registration Number from
 *   the destination's series, `recognised_service_from` as drafted) in the deciding transaction:
 *   all or none. Any other outcome (rejected, returned, withdrawn through the engine's
 *   `withdrawMovement`, expired) ends the termination and cancels the destination's draft: a
 *   transfer is not revised, it is started again.
 * - What other modules hear is what any end and any hire publish: `people.movement.applied.v1`
 *   for the origin's termination and `people.relationship.confirmed.v1` (then
 *   `people.movement.applied.v1` for the hire) for the destination.
 */
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../../kernel/access';
import { type Resolution, openCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { staleGroupsOf } from '../../movements/engine/apply';
import { notifyApplied } from '../../movements/engine/notices';
import { auditSubject, findMovement, subjectOf, updateMovement } from '../../movements/engine/rows';
import type { RelationshipKind } from '../core/domain/traits';
import { relationshipCancelled } from '../core/events';
import { CONTRACT_TERMS_GROUP, type ContractTermsInput } from '../core/fact-groups';
import { movementKind, relationshipKind } from '../core/kinds';
import { type MovementFinding, type MovementRow, applyMovement, closeMovement, movementsOf } from '../core/movements';
import { facts } from '../core/reads';
import { confirmDraft } from '../core/relationships';
import { type RelationshipRow, findRelationship, updateRelationship } from '../core/rows';
import { peopleMovement, peopleRelationship } from '../core/schema';
import { stopWatchingStart, stopWatchingTerm } from '../core/work';
import { NOT_COPIED, transferProposal } from './domain/chains';
import { authorizeEnding, draftTermination } from './ending';
import { refuse } from './errors';
import { ENTITY_TRANSFER_REQUEST } from './keys';
import { insertSuccessor } from './successors';

/** The reason of the origin's termination when none is given: the starter item named after the class. */
const DEFAULT_REASON = 'group_transfer';

export interface TransferToEntityInput {
  readonly relationshipId: Id;
  readonly destinationLegalEntityId: Id;
  /** The first day at the destination; the origin's last day is the day before. */
  readonly start: LocalDate;
  /** The destination's kind; default: the origin's. */
  readonly kind?: RelationshipKind | null;
  /** A termination reason of the Catalog; default `group_transfer`. */
  readonly reasonCode?: string | null;
  /** Values that replace the pre-filled ones, whole, by group: the destination's Establishment, unit, cost split, manager. */
  readonly contractTerms?: ContractTermsInput;
  readonly facts?: Readonly<Record<string, unknown>>;
  /** Omitted: the origin's recognised service (or its start). `null`: none. */
  readonly recognisedServiceFrom?: LocalDate | null;
  readonly workEmail?: string | null;
  readonly workPhone?: string | null;
}

export interface TransferView {
  readonly terminationMovementId: Id;
  readonly originRelationshipId: Id;
  readonly destinationRelationshipId: Id;
  readonly approvalCaseId: Id | null;
  readonly lastDay: LocalDate;
  readonly start: LocalDate;
  /** The groups pre-filled from the origin. */
  readonly copied: readonly string[];
  /** Warnings of the destination's validation, the pack's review and the chain rules. */
  readonly findings: readonly MovementFinding[];
  readonly originVersion: number;
}

/** The origin's facts in force on its last day, by group code (the values a known reading holds). */
async function currentFacts(ctx: OperationContext, relationshipId: Id, lastDay: LocalDate): Promise<Record<string, unknown>> {
  const view = await facts(ctx, { relationshipId, date: lastDay });
  const out: Record<string, unknown> = {};
  for (const [code, reading] of Object.entries(view.groups)) {
    if (reading.state === 'known') out[code] = reading.value;
  }
  return out;
}

const overridesOf = (input: Pick<TransferToEntityInput, 'contractTerms' | 'facts'>): Record<string, unknown> =>
  ({ ...(input.facts ?? {}), ...(input.contractTerms ? { [CONTRACT_TERMS_GROUP]: input.contractTerms } : {}) });

export interface TransferPreview {
  readonly lastDay: LocalDate;
  /** The destination's proposed values by group code, before the caller's changes. */
  readonly proposed: Readonly<Record<string, unknown>>;
  readonly copied: readonly string[];
  /** What a transfer never copies (beyond history). */
  readonly notCopied: readonly string[];
  readonly sameCountry: boolean;
}

/**
 * What a transfer would pre-fill at the destination: the origin's current facts as new values, the
 * Worker Category kept only within one country. For a form that shows it before the person
 * changes the Establishment, unit and the rest.
 */
export const transferPreview = defineQuery('people.transferPreview', async (ctx, input: { relationshipId: Id; destinationLegalEntityId: Id; start: LocalDate }): Promise<TransferPreview> => {
  const origin = await findRelationship(ctx, input.relationshipId);
  await authorizeEnding(ctx, origin);
  const start = LocalDate.parse(input.start);
  const lastDay = LocalDate.addDays(start, -1);
  const from = await getLegalEntity(ctx, { id: origin.legalEntityId });
  const to = await getLegalEntity(ctx, { id: input.destinationLegalEntityId });
  const sameCountry = from.country === to.country;
  const proposal = transferProposal({ current: await currentFacts(ctx, origin.id, LocalDate.max(lastDay, origin.startDate)), overrides: {}, sameCountry });
  return { lastDay, proposed: proposal.proposed, copied: proposal.copied, notCopied: [...NOT_COPIED], sameCountry };
});

/**
 * Transfers a person to another Legal Entity of the group in one operation: the origin's
 * termination and the destination's draft relationship (a `group_transfer` successor, pre-filled
 * from the origin), submitted together to one Approval Case (HR of both Legal Entities, quorum
 * all). Refused when the destination's values have errors, the chain rules or the pack block it,
 * or the origin cannot end on that day. Send the origin relationship's version.
 */
export const transferToEntity = defineCommand('people.transferToEntity', async (ctx, input: TransferToEntityInput): Promise<TransferView> => {
  const origin = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeEnding(ctx, origin);
  ctx.expectVersion(origin.version);
  const destinationId = newId();
  await authorize(ctx, { capability: 'huvela.people.manage', subject: { personId: origin.personId, relationshipId: destinationId, legalEntityId: input.destinationLegalEntityId }, classes: ['employment'] });
  const drafted = await draftTransfer(ctx, origin, { ...input, destinationId });
  const caseId = await submitTransfer(ctx, origin, drafted.termination, input.destinationLegalEntityId);
  const touched = await updateRelationship(ctx, origin, {});
  return { ...drafted.view, approvalCaseId: caseId, originVersion: touched.version };
});

/** Opens the transfer's single Approval Case about the origin's termination, which becomes `pending`. */
export async function submitTransfer(ctx: CommandContext, origin: RelationshipRow, termination: MovementRow, destinationLegalEntityId: Id, options: { requesterPersonId?: Id } = {}): Promise<Id> {
  const { subject } = await subjectOf(ctx, origin.id);
  const opened = await openCase(ctx, {
    ...(options.requesterPersonId ? { requesterPersonId: options.requesterPersonId } : {}),
    requestType: ENTITY_TRANSFER_REQUEST,
    subject: { kind: movementKind, id: termination.id, personId: origin.personId, relationshipId: origin.id, legalEntityId: origin.legalEntityId },
    revision: `${termination.id}:${termination.version + 1}`,
    facts: { originLegalEntity: origin.legalEntityId, destinationLegalEntity: destinationLegalEntityId, effectiveDate: termination.effectiveDate },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'route_not_coverable');
  await updateMovement(ctx, termination, { state: 'pending', approvalCaseId: opened.caseId });
  await recordAuditEvent(ctx, {
    action: 'people.movement.submitted',
    subject: auditSubject(termination.id, subject, movementKind),
    changes: [{ table: peopleMovement, id: termination.id, fields: [{ column: peopleMovement.state, from: 'draft', to: 'pending' }, { column: peopleMovement.approvalCaseId, to: opened.caseId }] }],
  });
  return opened.caseId;
}

/** Both halves of a drafted transfer: the termination that carries the decision, and the destination. */
export interface DraftedTransfer {
  readonly termination: MovementRow;
  readonly successorId: Id;
  readonly view: Omit<TransferView, 'approvalCaseId' | 'originVersion'>;
}

/**
 * Drafts both halves of a transfer the caller authorized (the command above, the demo): the
 * origin's termination and the destination's successor with the pre-filled values. Returns the
 * termination Movement, which carries the decision.
 */
export async function draftTransfer(
  ctx: CommandContext,
  origin: RelationshipRow,
  input: TransferToEntityInput & { readonly destinationId: Id; readonly terminationMovementId?: Id | null; readonly hireMovementId?: Id | null },
): Promise<DraftedTransfer> {
  if (input.destinationLegalEntityId === origin.legalEntityId) throw refuse('invalid_input', 'same_legal_entity', ['destinationLegalEntityId']);
  const start = LocalDate.parse(input.start);
  const lastDay = LocalDate.addDays(start, -1);
  const from = await getLegalEntity(ctx, { id: origin.legalEntityId });
  const to = await getLegalEntity(ctx, { id: input.destinationLegalEntityId });
  if (!to.active) throw refuse('domain_rule_violated', 'legal_entity_inactive', ['destinationLegalEntityId']);
  const current = await currentFacts(ctx, origin.id, LocalDate.max(lastDay, origin.startDate));
  const { movement: termination, findings: ending } = await draftTermination(ctx, origin, {
    lastDay,
    reasonCode: input.reasonCode?.trim() || DEFAULT_REASON,
    movementId: input.terminationMovementId ?? null,
  });
  const endingError = ending.find(finding => finding.severity === 'error');
  if (endingError) throw refuse('domain_rule_violated', 'termination_has_findings', [endingError.group, ...endingError.field], { because: endingError.labelKey });
  const proposal = transferProposal({ current, overrides: overridesOf(input), sameCountry: from.country === to.country });
  const { [CONTRACT_TERMS_GROUP]: terms, ...others } = proposal.proposed;
  const successor = await insertSuccessor(ctx, {
    id: input.destinationId,
    movementId: input.hireMovementId ?? null,
    predecessorRelationshipId: origin.id,
    successionKind: 'group_transfer',
    legalEntityId: to.id,
    kind: input.kind ?? origin.kind,
    start,
    ...(terms ? { contractTerms: terms as ContractTermsInput } : {}),
    facts: others,
    ...(input.recognisedServiceFrom !== undefined ? { recognisedServiceFrom: input.recognisedServiceFrom } : {}),
    workEmail: input.workEmail === undefined ? origin.workEmail : input.workEmail,
    workPhone: input.workPhone === undefined ? origin.workPhone : input.workPhone,
    plannedEnd: lastDay,
  });
  const error = successor.findings.find(finding => finding.severity === 'error');
  if (error) throw refuse('domain_rule_violated', 'transfer_has_findings', [error.group, ...error.field], { because: error.labelKey });
  const view: Omit<TransferView, 'approvalCaseId' | 'originVersion'> = {
    terminationMovementId: termination.id,
    originRelationshipId: origin.id,
    destinationRelationshipId: successor.relationship.id,
    lastDay,
    start,
    copied: proposal.copied,
    findings: successor.findings,
  };
  return { termination, successorId: successor.relationship.id, view };
}

/** The destination's draft of a transfer from the origin relationship `originId`. */
export async function destinationOf(ctx: OperationContext, originId: Id): Promise<RelationshipRow | null> {
  const [row] = await ctx.tx.select().from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.predecessorRelationshipId, originId),
      eq(peopleRelationship.successionKind, 'group_transfer'),
      eq(peopleRelationship.recordState, 'draft'),
    ))
    .limit(1);
  return row ?? null;
}

/** Cancels the destination's draft of a transfer that will not happen: its hire withdrawn, the record cancelled. */
async function discardDestination(ctx: CommandContext, destination: RelationshipRow, reason: string): Promise<void> {
  const { subject } = await subjectOf(ctx, destination.id);
  for (const movement of await movementsOf(ctx, destination.id)) await closeMovement(ctx, movement, subject, reason);
  await updateRelationship(ctx, destination, { recordState: 'cancelled', cancelledAt: ctx.clock.now(), cancelReason: reason });
  await recordAuditEvent(ctx, {
    action: 'people.relationship.cancelled',
    subject: { kind: relationshipKind, id: destination.id, personId: destination.personId, legalEntityId: destination.legalEntityId, employmentRelationshipId: destination.id },
    reason,
    changes: [{ table: peopleRelationship, id: destination.id, fields: [{ column: peopleRelationship.recordState, from: 'draft', to: 'cancelled' }] }],
  });
  await publish(ctx, relationshipCancelled, {
    subject: { kind: relationshipKind, id: destination.id },
    data: { relationshipId: destination.id, personId: destination.personId, legalEntityId: destination.legalEntityId, startDate: destination.startDate, wasConfirmed: false },
  });
  await stopWatchingStart(ctx, destination.id);
  await stopWatchingTerm(ctx, destination.id);
}

/**
 * Applies a decided transfer: the origin's termination, then the destination's confirmation (its
 * Registration Number, its hire, the chain check against the origin that has just ended). Both in
 * the caller's transaction, so a refusal of either leaves nothing written. A termination whose
 * status row changed since it was drafted is refused, which rolls the decision back.
 */
export async function applyTransfer(ctx: CommandContext, termination: MovementRow): Promise<void> {
  const destination = await destinationOf(ctx, termination.relationshipId);
  if (!destination) throw refuse('domain_rule_violated', 'transfer_destination_missing');
  const { subject } = await subjectOf(ctx, termination.relationshipId, { lock: true });
  const stale = await staleGroupsOf(ctx, termination, subject);
  if (stale.length > 0) throw refuse('domain_rule_violated', 'transfer_stale', null, { groups: stale.join(', ') });
  await applyMovement(ctx, termination, subject);
  const confirmed = await confirmDraft(ctx, await findRelationship(ctx, destination.id, { lock: true }), {});
  await notifyApplied(ctx, { movementId: termination.id, subject, type: 'termination', effectiveDate: termination.effectiveDate, correction: false });
  const { subject: arriving } = await subjectOf(ctx, destination.id);
  await notifyApplied(ctx, { movementId: confirmed.movementId, subject: arriving, type: 'hire', effectiveDate: destination.startDate, correction: false });
}

/**
 * The effect of the transfer Request Type, in the deciding transaction: approved applies both
 * halves; any other outcome ends the termination (`rejected`, or `withdrawn`) and cancels the
 * destination's draft. Idempotent: a termination already settled is left alone.
 */
export async function onTransferResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const termination = await findMovement(ctx, resolution.subject.id, { lock: true });
  if (termination.approvalCaseId !== resolution.caseId) return;
  if (termination.state !== 'pending' && termination.state !== 'draft') return;
  if (resolution.state === 'approved') {
    await applyTransfer(ctx, termination);
    return;
  }
  const { subject } = await subjectOf(ctx, termination.relationshipId);
  const to = resolution.state === 'rejected' ? 'rejected' : 'withdrawn';
  await updateMovement(ctx, termination, { state: to });
  await recordAuditEvent(ctx, {
    action: `people.movement.${to}`,
    subject: auditSubject(termination.id, subject, movementKind),
    reason: `Transfer between Legal Entities ${resolution.state}`,
    changes: [{ table: peopleMovement, id: termination.id, fields: [{ column: peopleMovement.state, from: termination.state, to }] }],
  });
  const destination = await destinationOf(ctx, termination.relationshipId);
  if (destination) await discardDestination(ctx, destination, `Transfer between Legal Entities ${resolution.state}`);
}
