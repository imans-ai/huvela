/**
 * The Employment Relationship's commands (ADR 0014): drafting one with its `hire` Movement,
 * confirming it as a direct HR hire, cancelling one that has not started, correcting its
 * Registration Number, and its work contact.
 *
 * A relationship belongs to one Legal Entity for life. Drafting writes no fact: the hire Movement
 * holds the proposed values until confirmation applies it, every fact-group row at once and
 * future-dated when the start is ahead. A hire may also go through its approval route
 * (`movements/engine`) instead of the direct confirmation.
 */
import { and, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import { authorize } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { catalogItems } from '../../../../kernel/catalog';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { afterCancellation, reactivateRecord } from '../../identity/lifecycle/retention';
import { schemesFor } from '../../identity/persons/identity';
import { findPerson } from '../../identity/persons/person-rows';
import { peoplePersonIdentifier } from '../../identity/persons/schema';
import { settingValue } from '../../identity/persons/settings';
import { type RelationshipKind, isRelationshipKind } from './domain/traits';
import { authorizeAboutRelationship } from './access';
import { movementReason } from './catalogs';
import { notFound, refuse } from './errors';
import { relationshipCancelled, relationshipConfirmed } from './events';
import { CONTRACT_TERMS_GROUP, type ContractTermsFact, type ContractTermsInput } from './fact-groups';
import { relationshipKind, relationshipToday } from './kinds';
import { type MovementFinding, type MovementSubject, applyMovement, closeMovement, insertMovement, movementsOf, validateMovement } from './movements';
import { type CancellationObjection, type MovementReview, cancellationObjectionSources, confirmationCheckList } from './ports';
import { allocateRegistration, correctedRegistration } from './numbers';
import { type RelationshipRow, findRelationship, updateRelationship } from './rows';
import { peopleRelationship } from './schema';
import { noShowUntil, relationshipPortFor } from './serving';
import { termEndingLeadDaysSetting } from './settings';
import { stopWatchingStart, stopWatchingTerm, watchStart, watchTerm } from './work';

/** The Processing Registry activity of the personnel record, whose purpose a cancellation ends. */
export const PERSONNEL_RECORD = 'people.personnel_record';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+\d][\d\s().-]{3,39}$/;

export interface DraftRelationshipInput {
  /** A chosen id (the demo derives it from a story key); a new one otherwise. */
  readonly id?: Id | null;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  /** The first day. It may be in the past (a late registration) or the future (a pre-hire). */
  readonly start: LocalDate;
  /** The contract terms; the Worker Category defaults to the serving pack's default for the kind. */
  readonly contractTerms?: ContractTermsInput;
  /** The values of the other registered fact groups the hire carries, by group code. */
  readonly facts?: Readonly<Record<string, unknown>>;
  /** A code of the `people.movement_reason` Catalog; a hire needs none. */
  readonly reasonCode?: string | null;
  readonly workEmail?: string | null;
  readonly workPhone?: string | null;
}

/** A relationship as its commands return it. */
export interface RelationshipSummary {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly recordState: RelationshipRow['recordState'];
  readonly registrationNumber: string | null;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly version: number;
}

export interface DraftResult {
  readonly relationship: RelationshipSummary;
  readonly movementId: Id;
  /** What confirmation would refuse (errors) or let through with a warning. */
  readonly findings: readonly MovementFinding[];
  readonly review: MovementReview;
  readonly pack: string;
  readonly recordsOnly: boolean;
}

export const summaryOf = (row: RelationshipRow): RelationshipSummary => ({
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  kind: row.kind,
  recordState: row.recordState,
  registrationNumber: row.registrationNumber,
  start: row.startDate,
  end: row.endDate,
  workEmail: row.workEmail,
  workPhone: row.workPhone,
  version: row.version,
});

function contact(input: { workEmail?: string | null; workPhone?: string | null }): { workEmail: string | null; workPhone: string | null } {
  const workEmail = input.workEmail?.trim().toLowerCase() || null;
  const workPhone = input.workPhone?.trim() || null;
  if (workEmail !== null && (workEmail.length > 254 || !EMAIL.test(workEmail))) throw refuse('invalid_input', 'work_email', ['workEmail']);
  if (workPhone !== null && !PHONE.test(workPhone)) throw refuse('invalid_input', 'work_phone', ['workPhone']);
  return { workEmail, workPhone };
}

async function checkReason(ctx: OperationContext, code: string | null | undefined, legalEntityId: Id, on: LocalDate): Promise<string | null> {
  const reason = code?.trim() || null;
  if (reason === null) return null;
  const offered = await catalogItems(ctx, { kind: movementReason.key, on, legalEntityId });
  if (!offered.items.some(item => item.code === reason)) throw refuse('invalid_input', 'unknown_reason', ['reasonCode']);
  return reason;
}

const subjectOf = (row: Pick<RelationshipRow, 'id' | 'personId' | 'legalEntityId' | 'kind'>, country: string): MovementSubject =>
  ({ id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, country, kind: row.kind });

/** The proposed values of a draft, by group code, from the draft's input. */
const proposedOf = (input: Pick<DraftRelationshipInput, 'contractTerms' | 'facts'>): Record<string, unknown> =>
  ({ ...(input.facts ?? {}), ...(input.contractTerms ? { [CONTRACT_TERMS_GROUP]: input.contractTerms } : {}) });

/**
 * Drafts a relationship: the record in `draft` and its `hire` Movement in `draft` with the values
 * of every fact group the hire carries, validated, and the pack's review. Findings do not stop a
 * draft; they stop its confirmation. A `contractor` or `external_worker` goes through the same
 * path, with the guardrails of `./external` inside the fact-group validation and the numbering: an
 * External Party and a Contract Coordinator in the contract terms, no Reporting Line and no
 * Registration Number.
 */
export const draftRelationship = defineCommand('people.draftRelationship', async (ctx, input: DraftRelationshipInput): Promise<DraftResult> => {
  const id = input.id ?? newId();
  await findPerson(ctx, input.personId);
  await authorize(ctx, { capability: 'huvela.people.manage', subject: { personId: input.personId, relationshipId: id, legalEntityId: input.legalEntityId }, classes: ['employment'] });
  return insertDraft(ctx, { ...input, id });
});

/**
 * Drafts a relationship whose creation the caller authorized (the command above, the demo): the
 * record, its hire Movement, and the overdue-start watch.
 */
export async function insertDraft(ctx: CommandContext, input: DraftRelationshipInput & { readonly movementId?: Id | null }): Promise<DraftResult> {
  if (!isRelationshipKind(input.kind)) throw refuse('invalid_input', 'unknown_kind', ['kind']);
  const start = LocalDate.parse(input.start);
  const id = input.id ?? newId();
  const person = await findPerson(ctx, input.personId);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  if (!entity.active) throw refuse('domain_rule_violated', 'legal_entity_inactive', ['legalEntityId']);
  const [taken] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, id)))
    .limit(1);
  if (taken) throw refuse('domain_rule_violated', 'relationship_exists');
  const reasonCode = await checkReason(ctx, input.reasonCode, entity.id, start);
  const { workEmail, workPhone } = contact(input);
  const subject: MovementSubject = { id, personId: person.id, legalEntityId: entity.id, country: entity.country, kind: input.kind };
  const validated = await validateMovement(ctx, { subject, type: 'hire', effectiveDate: start, proposed: proposedOf(input), reasonCode });

  const [row] = await ctx.tx.insert(peopleRelationship).values({
    id,
    organizationId: ctx.organization.id,
    personId: person.id,
    legalEntityId: entity.id,
    kind: input.kind,
    recordState: 'draft',
    startDate: start,
    workEmail,
    workPhone,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'people.relationship.drafted',
    subject: { kind: relationshipKind, id, personId: person.id, legalEntityId: entity.id, employmentRelationshipId: id },
    changes: [{ table: peopleRelationship, id, fields: [peopleRelationship.kind, peopleRelationship.recordState, peopleRelationship.startDate, peopleRelationship.legalEntityId] }],
  });
  const movement = await insertMovement(ctx, { id: input.movementId ?? null, subject, type: 'hire', reasonCode, effectiveDate: start, validated });
  await watchStart(ctx, { relationshipId: id, start, timeZone: entity.timeZone });
  return { relationship: summaryOf(row!), movementId: movement.id, findings: validated.findings, review: validated.review, pack: validated.pack, recordsOnly: validated.recordsOnly };
}

/**
 * The identifiers a confirmation needs (ADR 0014 item 2): the primary scheme of the pack serving
 * the Legal Entity (or the one the Organization made primary, under `generic`) and any scheme the
 * pack lists for `relationship_confirmation`. Returns the schemes the Person does not hold.
 */
async function missingIdentifiers(ctx: OperationContext, personId: Id, country: string, on: LocalDate): Promise<string[]> {
  const { schemes, serving } = await schemesFor(ctx, country, on);
  const wanted = new Set(schemes.filter(scheme => scheme.primary).map(scheme => scheme.code));
  for (const rule of serving.port.requiredFields) {
    if (rule.trigger === 'relationship_confirmation' && rule.group === 'identifiers') rule.fields.forEach(code => wanted.add(code));
  }
  if (wanted.size === 0) return [];
  const held = await ctx.tx.select({ scheme: peoplePersonIdentifier.scheme }).from(peoplePersonIdentifier)
    .where(and(
      eq(peoplePersonIdentifier.organizationId, ctx.organization.id),
      eq(peoplePersonIdentifier.personId, personId),
      inArray(peoplePersonIdentifier.scheme, [...wanted]),
      isNull(peoplePersonIdentifier.correctedAt),
      or(isNull(peoplePersonIdentifier.validTo), gte(peoplePersonIdentifier.validTo, on)),
    ));
  const schemesHeld = new Set(held.map(row => row.scheme));
  return [...wanted].filter(code => !schemesHeld.has(code)).sort();
}

export interface ConfirmRelationshipInput {
  readonly relationshipId: Id;
  /** A Registration Number that already exists; the series continues above it. Default: the next of the series. */
  readonly registrationNumber?: string | null;
}

export interface ConfirmResult {
  readonly relationship: RelationshipSummary;
  readonly movementId: Id;
  readonly findings: readonly MovementFinding[];
  readonly review: MovementReview;
}

/**
 * Confirms a draft as a direct HR hire: revalidates the hire, refuses while it has errors or the
 * Person lacks the pack's primary Identifier, allocates the Registration Number, applies the hire
 * Movement (every fact-group row at once, future-dated when the start is ahead; a past start
 * raises Period Impacts) and sets the record to `confirmed`. Send the relationship's version.
 */
export const confirmRelationship = defineCommand('people.confirmRelationship', async (ctx, input: ConfirmRelationshipInput): Promise<ConfirmResult> => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: row, classes: ['employment'] });
  ctx.expectVersion(row.version);
  // A hire submitted to its Approval Route is confirmed by its approved case, never here.
  if ((await movementsOf(ctx, row.id, 'hire')).some(item => item.state === 'pending')) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.people.movements_engine.errors.hire_awaiting_approval',
      message: 'people: the hire waits for its Approval Case',
      details: { rule: 'hire_awaiting_approval' },
    });
  }
  return confirmDraft(ctx, row, input);
});

/** Confirms a draft whose confirmation the caller authorized (the command above, the demo). */
export async function confirmDraft(ctx: CommandContext, row: RelationshipRow, input: Omit<ConfirmRelationshipInput, 'relationshipId'>): Promise<ConfirmResult> {
  if (row.recordState !== 'draft') throw refuse('domain_rule_violated', 'not_a_draft', null, { state: row.recordState });
  // A draft (the direct hire) or a pending hire whose Approval Case was just approved.
  const [movement] = (await movementsOf(ctx, row.id, 'hire')).filter(item => item.state === 'draft' || item.state === 'pending');
  if (!movement) throw notFound('movement');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const subject = subjectOf(row, entity.country);
  const validated = await validateMovement(ctx, { subject, type: 'hire', effectiveDate: row.startDate, proposed: movement.changes as Record<string, unknown>, reasonCode: movement.reasonCode });
  const errors = validated.findings.filter(finding => finding.severity === 'error');
  if (errors.length > 0) {
    throw refuse('domain_rule_violated', 'hire_has_findings', [errors[0]!.group, ...errors[0]!.field], { count: errors.length });
  }
  const missing = await missingIdentifiers(ctx, row.personId, entity.country, row.startDate);
  if (missing.length > 0) throw refuse('domain_rule_violated', 'primary_identifier_required', ['identifiers'], { schemes: missing.join(', ') });
  for (const check of confirmationCheckList()) {
    await check.check(ctx, { relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId, kind: row.kind, start: row.startDate });
  }

  const serving = relationshipPortFor(entity.country, row.startDate);
  const registrationNumber = await allocateRegistration(ctx, { relationshipId: row.id, legalEntityId: row.legalEntityId, kind: row.kind, typed: input.registrationNumber, port: serving.port });
  const applied = await applyMovement(ctx, movement, subject);
  const confirmed = await updateRelationship(ctx, row, { recordState: 'confirmed', registrationNumber, confirmedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'people.relationship.confirmed',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    changes: [{ table: peopleRelationship, id: row.id, fields: [{ column: peopleRelationship.recordState, from: 'draft', to: 'confirmed' }, peopleRelationship.registrationNumber] }],
  });
  await publish(ctx, relationshipConfirmed, {
    subject: { kind: relationshipKind, id: row.id },
    data: {
      relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId, kind: row.kind, startDate: row.startDate,
      ...(row.successionKind === 'group_transfer' && row.predecessorRelationshipId ? { transferredFrom: row.predecessorRelationshipId } : {}),
    },
  });
  await stopWatchingStart(ctx, row.id);
  const terms = (movement.changes as Record<string, unknown>)[CONTRACT_TERMS_GROUP] as ContractTermsFact | undefined;
  const rule = terms ? serving.port.contractTypes.find(item => item.type === terms.contractType && item.subtype === terms.contractSubtype) : undefined;
  const leadDays = (await settingValue(ctx, termEndingLeadDaysSetting)) ?? serving.port.termEndingLeadDays;
  await watchTerm(ctx, { relationshipId: row.id, plannedEnd: terms?.plannedEnd && (rule?.watchEnd ?? true) ? terms.plannedEnd : null, leadDays, timeZone: entity.timeZone });
  // A rehire reactivates a retained record.
  await reactivateRecord(ctx, { personId: row.personId, legalEntityId: row.legalEntityId });
  return { relationship: summaryOf(confirmed), movementId: applied.id, findings: validated.findings, review: validated.review };
}

export interface CancelRelationshipInput {
  readonly relationshipId: Id;
  readonly reason: string;
}

/**
 * Refuses the cancellation of a confirmed relationship that has started unless it is a no-show:
 * within the pack's window after the start, with no Movement other than the hire applied and no
 * objection from the areas that registered a source.
 */
async function refuseUnlessNoShow(ctx: CommandContext, row: RelationshipRow, country: string, today: LocalDate): Promise<void> {
  const until = noShowUntil(row.startDate, country);
  if (until === null) throw refuse('domain_rule_violated', 'already_started', null, { start: row.startDate });
  if (LocalDate.compare(today, until) > 0) throw refuse('domain_rule_violated', 'no_show_window_passed', null, { start: row.startDate, until });
  const objections: CancellationObjection[] = [];
  if ((await movementsOf(ctx, row.id)).some(movement => movement.type !== 'hire' && movement.state === 'applied')) {
    objections.push({ source: 'people', labelKey: 'huvela.people.relationships_core.objections.movements_applied' });
  }
  const subject = { relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId, kind: row.kind, start: row.startDate, today };
  for (const source of cancellationObjectionSources()) objections.push(...await source.objections(ctx, subject));
  if (objections.length > 0) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.people.relationships_core.errors.cancellation_objected',
      params: { count: objections.length },
      message: 'people: cancellation_objected',
      details: { rule: 'cancellation_objected', objections },
    });
  }
}

/**
 * Cancels a relationship that has not started: a draft, a confirmed pre-hire whose start is still
 * ahead (a pre-hire who never starts is cancelled, not terminated), or a no-show: a confirmed
 * relationship whose start has passed, within the pack's no-show window and with no objection
 * (otherwise it is a termination). Its Movements are withdrawn or cancelled,
 * `people.relationship.cancelled.v1` tells the pack's filing area, and the personnel record's
 * purpose ends when the Person has no other relationship in force with the Legal Entity. Send the
 * relationship's version.
 */
export const cancelRelationship = defineCommand('people.cancelRelationship', async (ctx, input: CancelRelationshipInput): Promise<RelationshipSummary> => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: row, classes: ['employment'] });
  ctx.expectVersion(row.version);
  return cancelUnstartedRelationship(ctx, row, input.reason);
});

/** For an authorised hand-over owner reversing the draft it created, never a confirmed hire. */
export async function cancelDraftForHiring(ctx: CommandContext, input: CancelRelationshipInput): Promise<void> {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  if (row.recordState === 'cancelled') return;
  if (row.recordState !== 'draft') throw refuse('domain_rule_violated', 'not_a_draft');
  await cancelUnstartedRelationship(ctx, row, input.reason);
}

async function cancelUnstartedRelationship(ctx: CommandContext, row: RelationshipRow, suppliedReason: string): Promise<RelationshipSummary> {
  const reason = suppliedReason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (row.recordState === 'cancelled') throw refuse('domain_rule_violated', 'already_cancelled');
  const today = relationshipToday(ctx);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  if (row.recordState === 'confirmed' && LocalDate.compare(row.startDate, today) <= 0) await refuseUnlessNoShow(ctx, row, entity.country, today);
  for (const movement of await movementsOf(ctx, row.id)) await closeMovement(ctx, movement, subjectOf(row, entity.country), reason);
  const cancelled = await updateRelationship(ctx, row, { recordState: 'cancelled', cancelledAt: ctx.clock.now(), cancelReason: reason });
  await recordAuditEvent(ctx, {
    action: 'people.relationship.cancelled',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    reason,
    changes: [{ table: peopleRelationship, id: row.id, fields: [{ column: peopleRelationship.recordState, from: row.recordState, to: 'cancelled' }] }],
  });
  await publish(ctx, relationshipCancelled, {
    subject: { kind: relationshipKind, id: row.id },
    data: { relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId, startDate: row.startDate, wasConfirmed: row.recordState === 'confirmed' },
  });
  await stopWatchingStart(ctx, row.id);
  await stopWatchingTerm(ctx, row.id);
  // A cancelled pre-hire is restricted at cancellation.
  await afterCancellation(ctx, { personId: row.personId, legalEntityId: row.legalEntityId });
  return summaryOf(cancelled);
}

export interface CorrectRegistrationNumberInput {
  readonly relationshipId: Id;
  readonly registrationNumber: string;
  readonly reason: string;
}

/**
 * Corrects a Registration Number that was recorded wrongly: its own Permission
 * (`huvela.registration_number.correct`), a reason, and the pack may veto it (in Brazil, once the
 * admission was transmitted). The old number stays in the audit trail and is never reused by the
 * series. Send the relationship's version.
 */
export const correctRegistrationNumber = defineCommand('people.correctRegistrationNumber', async (ctx, input: CorrectRegistrationNumberInput): Promise<RelationshipSummary> => {
  if (!ctx.can('huvela.registration_number.correct')) throw new HuvelaError('no_permission', { params: { permission: 'huvela.registration_number.correct' } });
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: row, classes: ['employment'] });
  ctx.expectVersion(row.version);
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (row.recordState !== 'confirmed' || row.registrationNumber === null) throw refuse('domain_rule_violated', 'no_registration_number');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const today = relationshipToday(ctx);
  const veto = relationshipPortFor(entity.country, today).port.vetoNumberCorrection({ kind: row.kind, start: row.startDate, registrationNumber: row.registrationNumber }, today);
  if (veto.veto) throw refuse('domain_rule_violated', 'number_correction_vetoed', ['registrationNumber'], veto.labelKey ? { because: veto.labelKey } : {});
  const registrationNumber = await correctedRegistration(ctx, { relationshipId: row.id, legalEntityId: row.legalEntityId, typed: input.registrationNumber });
  if (registrationNumber === row.registrationNumber) throw refuse('invalid_input', 'same_registration_number', ['registrationNumber']);
  const corrected = await updateRelationship(ctx, row, { registrationNumber });
  await recordAuditEvent(ctx, {
    action: 'people.relationship.registration_number_corrected',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    reason,
    changes: [{ table: peopleRelationship, id: row.id, fields: [{ column: peopleRelationship.registrationNumber, from: row.registrationNumber, to: registrationNumber }] }],
  });
  return summaryOf(corrected);
});

export interface ChangeWorkContactInput {
  readonly relationshipId: Id;
  readonly workEmail?: string | null;
  readonly workPhone?: string | null;
}

/** Changes the work e-mail and phone of a relationship (what the Directory shows). Send the relationship's version. */
export const changeWorkContact = defineCommand('people.changeWorkContact', async (ctx, input: ChangeWorkContactInput): Promise<RelationshipSummary> => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: row, classes: ['directory'] });
  ctx.expectVersion(row.version);
  if (row.recordState === 'cancelled') throw refuse('domain_rule_violated', 'already_cancelled');
  const values = contact(input);
  const changed = await updateRelationship(ctx, row, values);
  await recordAuditEvent(ctx, {
    action: 'people.relationship.work_contact_changed',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    changes: [{ table: peopleRelationship, id: row.id, fields: [peopleRelationship.workEmail, peopleRelationship.workPhone] }],
  });
  return summaryOf(changed);
});
