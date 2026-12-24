/**
 * The Movement commands (ADR 0015): propose (create or revise a draft), submit to its Approval
 * Route, withdraw, cancel an applied future Movement, and correct a past one with a Correction
 * Movement. Applying is not a command: it is the effect of the approved case (`apply.ts`).
 *
 * Who may start one: HR (`huvela.movements.manage` over the relationship) for every type; the
 * manager of the relationship (`huvela.movements.request`, reaching only their reports) for a job
 * change, a transfer and a reporting change. Nobody proposes a Movement about themself (the access
 * module refuses a write about oneself through a Grant, and the self rule writes nothing here).
 */
import { type FactValue, type PreviewRouteInput, type RoutePreview, cancelCase, openCase, previewRoute } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { catalogItems } from '../../../../kernel/catalog';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { locksTouching } from '../../../../kernel/periods';
import { LocalDate } from '../../../../kernel/time';
import { authorizeAboutRelationship } from '../../relationships/core/access';
import { movementReason } from '../../relationships/core/catalogs';
import {
  MOVEMENT_TYPES, MOVEMENT_TYPE_TABLE, type MovementOrigin, type MovementType, type TerminationFacts, reasonClassOf, terminationFacts,
} from '../../relationships/core/domain/movement-types';
import { movementKind, relationshipToday } from '../../relationships/core/kinds';
import {
  type MovementFinding, type MovementSubject, type ValidatedMovement, actorOf, caseIsOpen, inForce, insertMovement, validateMovement,
} from '../../relationships/core/movements';
import { type FactGroup, factGroup, registeredFactGroups } from '../../relationships/core/ports';
import type { RelationshipRow } from '../../relationships/core/rows';
import { peopleMovement } from '../../relationships/core/schema';
import {
  type Proposer, cancellationRefusal, changedGroups, correctionRefusal, isEditable, isProposable, isRetroactive, managerMayStart, requestTypeOf,
  transferMovesSomething,
} from './domain/lifecycle';
import { checkOwnCaseRequest, requestOwnCaseAuthority } from './authority-store';
import type { NoticeRegime } from './domain/authority';
import { acceptanceFindings, withdrawMovementAcceptances } from './documents';
import { refuse } from './errors';
import { movementCancelled } from './events';
import { checkOrigin, hookFindings, originOf } from './hooks';
import { type MovementRow, auditSubject, findMovement, subjectOf, updateMovement } from './rows';
import { type MovementDetail, groupViews, summaryOf } from './views';
import { contributedWarnings } from './warnings';

/** The fact group whose unit a transfer moves the relationship to. */
const ASSIGNMENT = 'assignment';

/**
 * Who is proposing: HR when the actor's `huvela.movements.manage` reaches the relationship, else the
 * manager of the relationship for the types a manager may start. Throws the access module's refusal.
 */
async function authorizeProposer(ctx: OperationContext, relationship: RelationshipRow, type: MovementType): Promise<Proposer> {
  if (ctx.can('huvela.movements.manage')) {
    try {
      await authorizeAboutRelationship(ctx, { capability: 'huvela.movements.manage', relationship, classes: ['employment'] });
      return 'hr';
    }
    catch (error) {
      if (!(HuvelaError.is(error, 'no_access') && managerMayStart(type) && ctx.can('huvela.movements.request'))) throw error;
    }
  }
  if (!managerMayStart(type)) throw refuse('no_access', 'type_needs_hr', ['type'], { type });
  await authorizeAboutRelationship(ctx, { capability: 'huvela.movements.request', relationship, classes: ['employment'] });
  return 'manager';
}

/** HR only: cancellations, Corrections and anything about a hire. */
async function authorizeHr(ctx: OperationContext, relationship: RelationshipRow): Promise<void> {
  await authorizeAboutRelationship(ctx, { capability: 'huvela.movements.manage', relationship, classes: ['employment'] });
}

/** A reason code of the `people.movement_reason` Catalog offered to the Legal Entity on the date, or `null`; refuses an unknown one. */
export async function checkReason(ctx: OperationContext, code: string | null | undefined, legalEntityId: Id, on: LocalDate): Promise<string | null> {
  const reason = code?.trim() || null;
  if (reason === null) return null;
  const offered = await catalogItems(ctx, { kind: movementReason.key, on, legalEntityId });
  if (!offered.items.some(item => item.code === reason)) throw refuse('invalid_input', 'unknown_reason', ['reasonCode']);
  return reason;
}

/** What the guards and reviews of other areas read besides the proposal itself. */
interface HookContext {
  readonly movementId?: Id | null;
  readonly reasonCode?: string | null;
  readonly origin?: MovementOrigin | null;
  readonly termination?: TerminationFacts | null;
}

/**
 * The engine's own findings on top of the Movement core's: something must change, a transfer must
 * change the unit or the work setting, and a Correction may change only what the corrected Movement
 * wrote, in groups that can be corrected. Then the warnings other areas contribute for the type
 * (`registerMovementWarningSource`), which never stop a submission, the guards of the type (errors)
 * and the reviews of other areas (warnings), which see the whole proposal (`hooks.ts`). Last, a
 * warning for each Acceptance the pack requires that no template could carry.
 */
async function engineFindings(
  ctx: OperationContext,
  input: { subject: MovementSubject; type: MovementType; effectiveDate: LocalDate; validated: ValidatedMovement; corrects: MovementRow | null } & HookContext,
): Promise<MovementFinding[]> {
  const { validated } = input;
  const groups = Object.keys(validated.values).map(code => factGroup(code)).filter((group): group is FactGroup => group !== undefined);
  const before = await inForce(ctx, groups, input.subject.id, input.corrects ? LocalDate.addDays(input.effectiveDate, -1) : input.effectiveDate);
  const beforeValues = Object.fromEntries([...before].map(([code, item]) => [code, item.value]));
  const findings: MovementFinding[] = [];
  const error = (labelKey: string, group = 'movement', params?: Readonly<Record<string, string>>): MovementFinding => ({ severity: 'error', group, field: [], labelKey, ...(params ? { params } : {}) });
  if (input.type !== 'hire' && input.corrects === null && changedGroups(validated.values, beforeValues).length === 0) {
    findings.push(error('huvela.people.movements_engine.errors.nothing_changes'));
  }
  if (input.type === 'transfer' && !transferMovesSomething(validated.values, beforeValues)) {
    findings.push(error('huvela.people.movements_engine.errors.transfer_moves_nothing'));
  }
  if (input.corrects) {
    const corrected = Object.keys(input.corrects.changes as Readonly<Record<string, unknown>>);
    for (const code of Object.keys(validated.values)) {
      if (!corrected.includes(code)) findings.push(error('huvela.people.movements_engine.errors.group_not_in_corrected', code, { group: code }));
      else if (!factGroup(code)?.correct) findings.push(error('huvela.people.movements_engine.errors.group_not_correctable', code, { group: code }));
    }
  }
  findings.push(...await contributedWarnings(ctx, {
    relationshipId: input.subject.id,
    personId: input.subject.personId,
    legalEntityId: input.subject.legalEntityId,
    type: input.type,
    effectiveDate: input.effectiveDate,
    reasonCode: input.reasonCode ?? null,
    changes: validated.values,
  }));
  findings.push(...await hookFindings(ctx, {
    movementId: input.movementId ?? null,
    relationshipId: input.subject.id,
    personId: input.subject.personId,
    legalEntityId: input.subject.legalEntityId,
    country: input.subject.country,
    kind: input.subject.kind,
    type: input.type,
    effectiveDate: input.effectiveDate,
    reasonCode: input.reasonCode ?? null,
    changes: validated.values,
    before: beforeValues,
    origin: input.origin ?? null,
    termination: input.termination ?? null,
    correctsMovementId: input.corrects?.id ?? null,
  }));
  findings.push(...await acceptanceFindings(ctx, { id: input.movementId ?? null, type: input.type, review: validated.review }));
  return findings;
}

/**
 * A proposal's whole validation, as the Movement form and a Movement Batch see it: the Movement
 * core's (fact groups and the pack's review) and the engine's own rules (something changes; a
 * transfer changes the unit or the work setting). Writes nothing.
 */
export async function reviewProposal(
  ctx: OperationContext,
  input: {
    subject: MovementSubject;
    type: MovementType;
    effectiveDate: LocalDate;
    proposed: Readonly<Record<string, unknown>>;
    reasonCode?: string | null;
    origin?: MovementOrigin | null;
    termination?: TerminationFacts | null;
  },
): Promise<{ validated: ValidatedMovement; findings: MovementFinding[] }> {
  const validated = await validateMovement(ctx, input);
  const findings = [
    ...validated.findings,
    ...await engineFindings(ctx, {
      subject: input.subject,
      type: input.type,
      effectiveDate: input.effectiveDate,
      validated,
      corrects: null,
      reasonCode: input.reasonCode ?? null,
      origin: input.origin ?? null,
      termination: input.termination ?? null,
    }),
  ];
  return { validated, findings };
}

/** A Movement of a Movement Batch is revised, submitted and withdrawn only through its batch. */
function refuseBatchRow(row: MovementRow): void {
  if (row.batchId !== null) throw refuse('domain_rule_violated', 'decided_by_batch', null, { batchId: row.batchId });
}

async function detailOf(
  ctx: OperationContext,
  row: MovementRow,
  subject: MovementSubject,
  extra: { findings: readonly MovementFinding[]; pack: string | null; recordsOnly: boolean },
): Promise<MovementDetail> {
  return {
    ...summaryOf(row, subject),
    groupsView: await groupViews(ctx, { subject, effectiveDate: row.effectiveDate, changes: row.changes as Readonly<Record<string, unknown>> }),
    findings: extra.findings,
    review: row.review,
    retroactive: isRetroactive(row.effectiveDate, relationshipToday(ctx)),
    requestType: requestTypeOf(row.type, row.correctsMovementId !== null),
    approvers: await draftApprovers(ctx, row, subject),
    pack: extra.pack,
    recordsOnly: extra.recordsOnly,
  };
}

/** A Movement is about to be revised: it must be editable, of the same relationship, and the caller must send its version. */
async function lockEditable(ctx: CommandContext, id: Id, relationshipId: Id): Promise<MovementRow> {
  const row = await findMovement(ctx, id, { lock: true });
  if (row.relationshipId !== relationshipId) throw refuse('invalid_input', 'other_relationship', ['relationshipId']);
  ctx.expectVersion(row.version);
  if (!isEditable(row.state)) throw refuse('domain_rule_violated', 'not_editable', null, { state: row.state });
  refuseBatchRow(row);
  return row;
}

export interface ProposeMovementInput {
  /** The draft (or stale Movement) to revise; absent for a new one. Send its version. */
  readonly id?: Id | null;
  readonly relationshipId: Id;
  readonly type: MovementType;
  /** The first day of the new values. In the past, the Movement is retroactive; in the future, written future-dated when approved. */
  readonly effectiveDate: LocalDate;
  /** A code of the `people.movement_reason` Catalog. */
  readonly reasonCode?: string | null;
  /** The absolute values of the fact groups it changes, by group code (never deltas). */
  readonly changes: Readonly<Record<string, unknown>>;
  /**
   * The record of another area it is proposed from (`{ area: 'journeys', ref: <case id> }`): stored
   * and returned, read by the type's guards; fixed when the Movement is created (a revision may
   * repeat it or leave it out). Not accepted from the HTTP route: areas pass it in process.
   */
  readonly origin?: MovementOrigin | null;
}

/**
 * Creates or revises a Movement draft and returns it with its validation: the type's must and may
 * groups (a group the type does not allow, or one it requires and is missing, is a finding), the
 * engine's rules (something changes; a transfer changes the unit or the work setting), before and
 * after per group, the pack's review (errors, warnings, required Acceptances and documents,
 * deadlines) and whether it is retroactive. Findings never stop a draft; they stop its submission.
 * A hire is revised here (its effective date is the relationship's start); it is drafted with the
 * relationship.
 */
export const proposeMovement = defineCommand('people.proposeMovement', async (ctx, input: ProposeMovementInput): Promise<MovementDetail> => {
  if (!(MOVEMENT_TYPES as readonly string[]).includes(input.type)) throw refuse('invalid_input', 'unknown_type', ['type']);
  if (!isProposable(input.type)) throw refuse('unsupported', 'type_not_available', ['type'], { type: input.type });
  if (input.type === 'pay_change' && !registeredFactGroups().some(group => group.id === 'base_pay')) {
    throw refuse('unsupported', 'pay_group_not_registered', ['type']);
  }
  const { relationship, subject } = await subjectOf(ctx, input.relationshipId, { lock: true });
  await authorizeProposer(ctx, relationship, input.type);
  const existing = input.id ? await lockEditable(ctx, input.id, relationship.id) : null;
  if (existing && existing.type !== input.type) throw refuse('invalid_input', 'type_fixed', ['type']);
  const origin = proposedOrigin(existing, input.origin);
  if (input.type === 'hire' ? !existing || relationship.recordState !== 'draft' : relationship.recordState !== 'confirmed') {
    throw refuse('domain_rule_violated', input.type === 'hire' ? 'hire_through_draft' : 'relationship_not_confirmed');
  }
  const corrects = existing?.correctsMovementId ? await findMovement(ctx, existing.correctsMovementId) : null;
  const effectiveDate = input.type === 'hire' ? relationship.startDate : corrects ? corrects.effectiveDate : LocalDate.parse(input.effectiveDate);
  const reasonCode = await checkReason(ctx, input.reasonCode, relationship.legalEntityId, effectiveDate);
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate, proposed: input.changes, reasonCode });
  const findings = [...validated.findings, ...await engineFindings(ctx, { subject, type: input.type, effectiveDate, validated, corrects, movementId: existing?.id ?? null, reasonCode, origin })];

  let row: MovementRow;
  if (existing) {
    row = await updateMovement(ctx, existing, {
      state: 'draft',
      reasonCode,
      effectiveDate,
      changes: validated.values,
      basedOn: validated.basedOn,
      review: validated.review,
      pins: [...validated.review.used],
    });
    await recordAuditEvent(ctx, {
      action: 'people.movement.revised',
      subject: auditSubject(row.id, subject, movementKind),
      changes: [{ table: peopleMovement, id: row.id, fields: [peopleMovement.effectiveDate, peopleMovement.changes, peopleMovement.reasonCode, { column: peopleMovement.state, from: existing.state, to: 'draft' }] }],
    });
  }
  else {
    row = await insertMovement(ctx, { subject, type: input.type, reasonCode, effectiveDate, validated, origin });
  }
  return detailOf(ctx, row, subject, { findings, pack: validated.pack, recordsOnly: validated.recordsOnly });
});

/** The origin a proposal keeps: a new Movement's, checked; a revision's stored one, which a caller may repeat but not change. */
function proposedOrigin(existing: MovementRow | null, given: MovementOrigin | null | undefined): MovementOrigin | null {
  const origin = checkOrigin(given);
  if (!existing) return origin;
  const stored = originOf(existing);
  if (origin !== null && (stored === null || stored.area !== origin.area || stored.ref !== origin.ref)) throw refuse('invalid_input', 'origin_fixed', ['origin']);
  return stored;
}

export interface CorrectMovementInput {
  /** The applied Movement whose effective date has arrived. */
  readonly movementId: Id;
  /** What it should have written, by group: only groups the corrected Movement wrote. */
  readonly changes: Readonly<Record<string, unknown>>;
  readonly reasonCode?: string | null;
  /** Why the recorded values were wrong. */
  readonly reason: string;
}

/**
 * Drafts a Correction Movement of an applied past Movement (HR): same type and effective date, the
 * values it should have written, pointing to it. Submitted like any Movement (its own Request
 * Type); once approved it writes Corrections, which keep the corrected rows for "as known at". The
 * corrected Movement stays applied and unchanged. A future Movement is cancelled instead.
 */
export const correctMovement = defineCommand('people.correctMovement', async (ctx, input: CorrectMovementInput): Promise<MovementDetail> => {
  const corrected = await findMovement(ctx, input.movementId, { lock: true });
  const { relationship, subject } = await subjectOf(ctx, corrected.relationshipId, { lock: true });
  await authorizeHr(ctx, relationship);
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const refusal = correctionRefusal(corrected, relationshipToday(ctx));
  if (refusal) throw refuse('domain_rule_violated', refusal, null, { state: corrected.state });
  const reasonCode = await checkReason(ctx, input.reasonCode ?? corrected.reasonCode, relationship.legalEntityId, corrected.effectiveDate);
  const validated = await validateMovement(ctx, { subject, type: corrected.type, effectiveDate: corrected.effectiveDate, proposed: input.changes, reasonCode });
  const findings = [...validated.findings, ...await engineFindings(ctx, { subject, type: corrected.type, effectiveDate: corrected.effectiveDate, validated, corrects: corrected, reasonCode })];
  const inserted = await insertMovement(ctx, { subject, type: corrected.type, reasonCode, effectiveDate: corrected.effectiveDate, validated });
  const row = await updateMovement(ctx, inserted, { correctsMovementId: corrected.id });
  await recordAuditEvent(ctx, {
    action: 'people.movement.correction_drafted',
    subject: auditSubject(row.id, subject, movementKind),
    reason,
    changes: [{ table: peopleMovement, id: row.id, fields: [{ column: peopleMovement.correctsMovementId, to: corrected.id }] }],
  });
  return detailOf(ctx, row, subject, { findings, pack: validated.pack, recordsOnly: validated.recordsOnly });
});

export interface SubmitMovementInput {
  readonly movementId: Id;
  /**
   * Its Approval Case is to authorise the Movement, not apply it (ADR 0082): once approved it is
   * `authorized` under the authority kind `people.movement_case` and applied by `applyAuthorized`
   * at the Communication. For a termination only, with its notice regime; the authority covers it,
   * the reason and the termination's `modality`, which it must name.
   */
  readonly authorizeOnApproval?: { readonly noticeRegime: NoticeRegime } | null;
}

/**
 * Submits a draft to its Approval Route: revalidates it against what is in force now (records the
 * rows it is based on from here on), refuses while it has errors, opens the Approval Case of its
 * type's Request Type (a Correction Movement's own) with its facts, and makes it `pending`. Send
 * the Movement's version.
 */
export const submitMovement = defineCommand('people.submitMovement', async (ctx, input: SubmitMovementInput): Promise<MovementDetail> => {
  const row = await findMovement(ctx, input.movementId, { lock: true });
  const { relationship, subject } = await subjectOf(ctx, row.relationshipId, { lock: true });
  const corrects = row.correctsMovementId ? await findMovement(ctx, row.correctsMovementId) : null;
  if (row.type === 'hire' || corrects) await authorizeHr(ctx, relationship);
  else await authorizeProposer(ctx, relationship, row.type);
  ctx.expectVersion(row.version);
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'not_a_draft', null, { state: row.state });
  refuseBatchRow(row);
  if (row.requestedBy !== actorOf(ctx) && !ctx.can('huvela.movements.manage')) throw refuse('no_access', 'not_your_movement');
  return submitDraft(ctx, row, subject, corrects, { authorizeOnApproval: input.authorizeOnApproval ?? null });
});

/** The facts a Movement's Approval Case is opened with, which its route conditions and rules read. */
function caseFactsOf(input: {
  type: MovementType;
  reasonCode: string | null;
  subject: MovementSubject;
  effectiveDate: LocalDate;
  today: LocalDate;
  values: Readonly<Record<string, unknown>>;
  termination: TerminationFacts | null;
  destinationUnit: Id | null;
}): Readonly<Record<string, FactValue>> {
  const facts: Record<string, FactValue> = {
    movementType: input.type,
    reasonClass: reasonClassOf(input.reasonCode),
    legalEntity: input.subject.legalEntityId,
    effectiveDate: input.effectiveDate,
    retroactive: isRetroactive(input.effectiveDate, input.today),
    factGroups: Object.keys(input.values).sort().join(','),
    destinationUnit: input.destinationUnit,
  };
  if (input.termination) {
    facts.modality = input.termination.modality;
    facts.initiator = input.termination.initiator;
    facts.protection = input.termination.protection;
  }
  return facts;
}

/**
 * The unit the relationship is assigned to once the Movement holds (the route fact
 * `destinationUnit`, whose Unit Head a transfer's variant asks): the unit the Movement assigns,
 * else the one assigned on the effective date; `null` when neither is known.
 */
async function destinationUnitOf(ctx: OperationContext, relationshipId: Id, values: Readonly<Record<string, unknown>>, effectiveDate: LocalDate): Promise<Id | null> {
  const unitOf = (value: unknown): Id | null => {
    const unitId = value && typeof value === 'object' ? (value as { unitId?: unknown }).unitId : null;
    return typeof unitId === 'string' && unitId !== '' ? unitId as Id : null;
  };
  const proposed = unitOf(values[ASSIGNMENT]);
  if (proposed) return proposed;
  const group = factGroup(ASSIGNMENT);
  if (!group) return null;
  return unitOf((await inForce(ctx, [group], relationshipId, effectiveDate)).get(ASSIGNMENT)?.value);
}

/** A termination's route facts (`people.termination` exports them; a Correction's Request Type does not): stored when drafted, else what its reason says. */
const terminationOf = (row: MovementRow, corrects: MovementRow | null): TerminationFacts | null =>
  (row.type === 'termination' && corrects === null ? row.termination ?? terminationFacts({}, row.reasonCode) : null);

/**
 * Submits a draft whose submission the caller authorized (the command above, the demo):
 * revalidation, the Approval Case, `pending`. `requesterPersonId` names who asked when the actor
 * is not a linked person (the demo).
 */
export async function submitDraft(
  ctx: CommandContext,
  row: MovementRow,
  subject: MovementSubject,
  corrects: MovementRow | null,
  options: { requesterPersonId?: Id; authorizeOnApproval?: { readonly noticeRegime: NoticeRegime } | null } = {},
): Promise<MovementDetail> {
  const held = options.authorizeOnApproval ?? null;
  if (held) checkOwnCaseRequest(row, held.noticeRegime);
  const validated = await validateMovement(ctx, { subject, type: row.type, effectiveDate: row.effectiveDate, proposed: row.changes as Readonly<Record<string, unknown>>, reasonCode: row.reasonCode });
  const termination = terminationOf(row, corrects);
  const findings = [
    ...validated.findings,
    ...await engineFindings(ctx, { subject, type: row.type, effectiveDate: row.effectiveDate, validated, corrects, movementId: row.id, reasonCode: row.reasonCode, origin: originOf(row), termination }),
  ];
  const errors = findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) throw refuse('domain_rule_violated', 'movement_has_findings', [errors[0]!.group, ...errors[0]!.field], { count: errors.length });

  const today = relationshipToday(ctx);
  const opened = await openCase(ctx, {
    ...(options.requesterPersonId ? { requesterPersonId: options.requesterPersonId } : {}),
    requestType: requestTypeOf(row.type, corrects !== null),
    subject: { kind: movementKind, id: row.id, personId: subject.personId, relationshipId: subject.id, legalEntityId: subject.legalEntityId },
    revision: `${row.id}:${row.version + 1}`,
    facts: caseFactsOf({
      type: row.type,
      reasonCode: row.reasonCode,
      subject,
      effectiveDate: row.effectiveDate,
      today,
      values: validated.values,
      termination,
      destinationUnit: await destinationUnitOf(ctx, subject.id, validated.values, row.effectiveDate),
    }),
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'route_not_coverable');
  const pending = await updateMovement(ctx, row, {
    state: 'pending',
    changes: validated.values,
    basedOn: validated.basedOn,
    review: validated.review,
    pins: [...validated.review.used],
    approvalCaseId: opened.caseId,
  });
  await requestOwnCaseAuthority(ctx, pending, held ? { caseId: opened.caseId, noticeRegime: held.noticeRegime } : null);
  await recordAuditEvent(ctx, {
    action: 'people.movement.submitted',
    subject: auditSubject(row.id, subject, movementKind),
    changes: [{ table: peopleMovement, id: row.id, fields: [{ column: peopleMovement.state, from: 'draft', to: 'pending' }, { column: peopleMovement.approvalCaseId, to: opened.caseId }] }],
  });
  return detailOf(ctx, pending, subject, { findings, pack: validated.pack, recordsOnly: validated.recordsOnly });
}

export interface WithdrawMovementInput {
  readonly movementId: Id;
  readonly reason?: string | null;
}

/**
 * Withdraws a Movement that is not applied (its requester, or HR): a draft or a stale one becomes
 * `withdrawn`; a pending one has its Approval Case cancelled, which withdraws it, and the
 * Acceptances it asked for are withdrawn. Nothing is written to the facts. Send its version.
 */
export const withdrawMovement = defineCommand('people.withdrawMovement', async (ctx, input: WithdrawMovementInput): Promise<MovementDetail> => {
  const row = await findMovement(ctx, input.movementId, { lock: true });
  const { relationship, subject } = await subjectOf(ctx, row.relationshipId);
  const mine = row.requestedBy === actorOf(ctx);
  if (mine && !ctx.can('huvela.movements.manage')) await authorizeProposer(ctx, relationship, row.type);
  else await authorizeHr(ctx, relationship);
  ctx.expectVersion(row.version);
  const reason = input.reason?.trim() || 'Withdrawn by its requester or HR';
  if (row.state !== 'draft' && row.state !== 'stale' && row.state !== 'pending') throw refuse('domain_rule_violated', 'not_withdrawable', null, { state: row.state });
  refuseBatchRow(row);
  // An open case (pending, or returned to its author) is cancelled; its resolution withdraws a pending Movement.
  if (row.approvalCaseId && await caseIsOpen(ctx, row.approvalCaseId)) await cancelCase(ctx, { caseId: row.approvalCaseId, reason });
  const current = await findMovement(ctx, row.id);
  if (current.state !== 'withdrawn') {
    await updateMovement(ctx, current, { state: 'withdrawn' });
    await recordAuditEvent(ctx, {
      action: 'people.movement.withdrawn',
      subject: auditSubject(row.id, subject, movementKind),
      reason,
      changes: [{ table: peopleMovement, id: row.id, fields: [{ column: peopleMovement.state, from: current.state, to: 'withdrawn' }] }],
    });
    await withdrawMovementAcceptances(ctx, row.id, reason);
  }
  return detailOf(ctx, await findMovement(ctx, row.id), subject, { findings: [], pack: null, recordsOnly: false });
});

export interface CancelMovementInput {
  readonly movementId: Id;
  readonly reason: string;
}

/**
 * Cancels an applied Movement whose effective date is still ahead (HR): every group's future row
 * is cancelled, the Movement becomes `cancelled` (the one change an applied Movement allows) and
 * `people.movement.cancelled.v1` is published. A Movement already in effect is corrected instead;
 * a hire is cancelled with its relationship. Send its version.
 */
export const cancelMovement = defineCommand('people.cancelMovement', async (ctx, input: CancelMovementInput): Promise<MovementDetail> => {
  const row = await findMovement(ctx, input.movementId, { lock: true });
  const { relationship, subject } = await subjectOf(ctx, row.relationshipId, { lock: true });
  await authorizeHr(ctx, relationship);
  ctx.expectVersion(row.version);
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const refusal = cancellationRefusal(row, relationshipToday(ctx));
  if (refusal) throw refuse('domain_rule_violated', refusal, null, { state: row.state });
  const cancelled = await cancelApplied(ctx, row, subject, reason);
  return detailOf(ctx, cancelled, subject, { findings: [], pack: null, recordsOnly: false });
});

/** Cancels an applied future Movement whose cancellation the caller authorized and checked (the command above, the demo). */
export async function cancelApplied(ctx: CommandContext, row: MovementRow, subject: MovementSubject, reason: string): Promise<MovementRow> {
  const codes = Object.keys(row.changes as Readonly<Record<string, unknown>>);
  for (const code of codes) {
    const group = factGroup(code);
    if (!group?.cancel) throw refuse('domain_rule_violated', 'group_not_cancellable', null, { group: code });
    await group.cancel(ctx, { relationshipId: subject.id, effectiveDate: row.effectiveDate, reason });
  }
  const cancelled = await updateMovement(ctx, row, { state: 'cancelled' });
  await recordAuditEvent(ctx, {
    action: 'people.movement.cancelled',
    subject: auditSubject(row.id, subject, movementKind),
    reason,
    changes: [{ table: peopleMovement, id: row.id, fields: [{ column: peopleMovement.state, from: 'applied', to: 'cancelled' }] }],
  });
  await publish(ctx, movementCancelled, {
    subject: { kind: movementKind, id: row.id },
    legalEntityId: subject.legalEntityId,
    data: {
      movementId: row.id,
      relationshipId: subject.id,
      personId: subject.personId,
      legalEntityId: subject.legalEntityId,
      type: row.type,
      effectiveDate: row.effectiveDate,
      factGroups: codes.sort(),
    },
  });
  return cancelled;
}

/** One fact group the form offers for a type, with what is in force. */
export interface MovementStartGroup {
  readonly code: string;
  readonly labelKey: string;
  readonly dataClass: string;
  /** The type must change it (when the relationship's traits call for it). */
  readonly required: boolean;
  /** What is in force on the effective date; `null` when nothing is. */
  readonly before: unknown;
}

export interface MovementStart {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly type: MovementType;
  readonly effectiveDate: LocalDate;
  readonly proposer: Proposer;
  readonly groups: readonly MovementStartGroup[];
}

/**
 * What the Movement form starts from for a relationship, a type and a date: the registered fact
 * groups the type may change, which it must change, and what each holds on the date. Refused like
 * the proposal would be (who may start which type), so the form never offers what cannot be sent.
 */
export const movementStart = defineQuery('people.movementStart', async (ctx, input: { relationshipId: Id; type: MovementType; effectiveDate: LocalDate }): Promise<MovementStart> => {
  if (!isProposable(input.type) || input.type === 'hire') throw refuse('unsupported', 'type_not_available', ['type'], { type: input.type });
  const { relationship, subject } = await subjectOf(ctx, input.relationshipId);
  const proposer = await authorizeProposer(ctx, relationship, input.type);
  const effectiveDate = LocalDate.parse(input.effectiveDate);
  const row = MOVEMENT_TYPE_TABLE[input.type];
  const groups = registeredFactGroups().filter(group => row.must.includes(group.id) || row.may.includes(group.id));
  const before = await inForce(ctx, groups, subject.id, effectiveDate);
  return {
    relationshipId: relationship.id,
    personId: relationship.personId,
    legalEntityId: relationship.legalEntityId,
    type: input.type,
    effectiveDate,
    proposer,
    groups: groups.map(group => ({ code: group.id, labelKey: group.labelKey, dataClass: group.dataClass, required: row.must.includes(group.id), before: before.get(group.id)?.value ?? null })),
  };
});

/** A closed period a retroactive Movement would touch: the Period Lock, its owner and its dates. */
export interface PeriodImpactPreview {
  readonly lockId: Id;
  /** The module that closed it (`payroll`, `time-off`). */
  readonly owner: string;
  readonly kind: string;
  readonly from: LocalDate;
  /** The first day after the period. */
  readonly to: LocalDate;
  /** The fact groups whose rows it pinned. */
  readonly groups: readonly string[];
}

/** What the Movement form's consequence panel shows while the fields change. */
export interface MovementConsequence {
  readonly type: MovementType;
  readonly effectiveDate: LocalDate;
  /** Before and after per fact group the Movement carries. */
  readonly groupsView: MovementDetail['groupsView'];
  readonly findings: readonly MovementFinding[];
  readonly review: MovementDetail['review'];
  readonly retroactive: boolean;
  readonly pack: string | null;
  readonly recordsOnly: boolean;
  /** The closed periods the rows would touch (a Period Impact each, recorded when it is applied). */
  readonly periodImpacts: readonly PeriodImpactPreview[];
  /** Who would decide it, resolved today; `null` when the route cannot be read yet. */
  readonly approvers: RoutePreview | null;
  /** The Approval Request Type it would be decided under. */
  readonly requestType: string;
}

/**
 * The consequence of a Movement as the form holds it, before anything is saved: the whole
 * validation of the proposal (the fact groups', the pack's review and the engine's rules), before
 * and after per fact group, whether it is retroactive and which closed periods it would touch, and
 * who would decide it. Refused like the proposal would be (who may start which type, and about
 * whom), so the panel never shows what cannot be sent. Writes nothing: submitting still goes
 * through `proposeMovement` and `submitMovement`, with their approval and audit.
 */
export const movementConsequence = defineQuery('people.movementConsequence', async (ctx, input: ProposeMovementInput): Promise<MovementConsequence> => {
  if (!(MOVEMENT_TYPES as readonly string[]).includes(input.type)) throw refuse('invalid_input', 'unknown_type', ['type']);
  if (!isProposable(input.type) || input.type === 'hire') throw refuse('unsupported', 'type_not_available', ['type'], { type: input.type });
  const { relationship, subject } = await subjectOf(ctx, input.relationshipId);
  await authorizeProposer(ctx, relationship, input.type);
  const existing = input.id ? await findMovement(ctx, input.id) : null;
  if (existing && existing.relationshipId !== relationship.id) throw refuse('invalid_input', 'other_relationship', ['relationshipId']);
  const corrects = existing?.correctsMovementId ? await findMovement(ctx, existing.correctsMovementId) : null;
  const effectiveDate = corrects ? corrects.effectiveDate : LocalDate.parse(input.effectiveDate);
  const reasonCode = await checkReason(ctx, input.reasonCode, relationship.legalEntityId, effectiveDate);
  const validated = await validateMovement(ctx, { subject, type: input.type, effectiveDate, proposed: input.changes, reasonCode });
  const origin = existing ? originOf(existing) : checkOrigin(input.origin);
  const findings = [...validated.findings, ...await engineFindings(ctx, { subject, type: input.type, effectiveDate, validated, corrects, movementId: existing?.id ?? null, reasonCode, origin })];
  const today = relationshipToday(ctx);
  const retroactive = isRetroactive(effectiveDate, today);
  const requestType = requestTypeOf(input.type, corrects !== null);
  return {
    type: input.type,
    effectiveDate,
    groupsView: await groupViews(ctx, { subject, effectiveDate, changes: validated.values }),
    findings,
    review: validated.review,
    retroactive,
    pack: validated.pack,
    recordsOnly: validated.recordsOnly,
    periodImpacts: retroactive ? await periodImpactsOf(ctx, relationship.id, effectiveDate, Object.keys(validated.values)) : [],
    approvers: await approversOf(ctx, {
      requestType,
      subject: { kind: movementKind, id: existing?.id ?? relationship.id, personId: subject.personId, relationshipId: subject.id, legalEntityId: subject.legalEntityId },
      facts: caseFactsOf({
        type: input.type,
        reasonCode,
        subject,
        effectiveDate,
        today,
        values: validated.values,
        termination: null,
        destinationUnit: await destinationUnitOf(ctx, subject.id, validated.values, effectiveDate),
      }),
    }),
    requestType,
  };
});

/** The Period Locks the groups' Timeline rows from `from` on would touch, one entry per lock. */
async function periodImpactsOf(ctx: OperationContext, relationshipId: Id, from: LocalDate, codes: readonly string[]): Promise<PeriodImpactPreview[]> {
  const byLock = new Map<Id, PeriodImpactPreview>();
  for (const code of codes) {
    const timeline = factGroup(code)?.timeline;
    if (!timeline) continue;
    for (const touch of await locksTouching(ctx, { timeline, subjectId: relationshipId, interval: { from, to: null } })) {
      const held = byLock.get(touch.lockId);
      byLock.set(touch.lockId, held
        ? { ...held, groups: [...held.groups, code] }
        : { lockId: touch.lockId, owner: touch.owner, kind: touch.kind, from: touch.from, to: touch.to, groups: [code] });
    }
  }
  return [...byLock.values()].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

/**
 * Who would decide a draft (or stale) Movement if it were submitted now, with the facts its case
 * would be opened with; `null` for any other state, or when the route cannot be read.
 */
export async function draftApprovers(ctx: OperationContext, row: MovementRow, subject: MovementSubject): Promise<RoutePreview | null> {
  if (row.state !== 'draft' && row.state !== 'stale') return null;
  const values = row.changes as Readonly<Record<string, unknown>>;
  return approversOf(ctx, {
    requestType: requestTypeOf(row.type, row.correctsMovementId !== null),
    subject: { kind: movementKind, id: row.id, personId: subject.personId, relationshipId: subject.id, legalEntityId: subject.legalEntityId },
    facts: caseFactsOf({
      type: row.type,
      reasonCode: row.reasonCode,
      subject,
      effectiveDate: row.effectiveDate,
      today: relationshipToday(ctx),
      values,
      termination: row.correctsMovementId === null ? terminationOf(row, null) : null,
      destinationUnit: await destinationUnitOf(ctx, subject.id, values, row.effectiveDate),
    }),
  });
}

/** Who would decide, or `null` when the route cannot be resolved yet (a Request Type not registered, facts it cannot read). */
async function approversOf(ctx: OperationContext, input: PreviewRouteInput): Promise<RoutePreview | null> {
  try {
    return await previewRoute(ctx, input);
  }
  catch (error) {
    if (HuvelaError.is(error)) return null;
    throw error;
  }
}
