/**
 * Hiring Requisitions (ADR 0070): the authorisation to hire N people for one Legal Entity,
 * Establishment, unit and Job, with a budget and N Requisition Slots.
 *
 * - `draftRequisition` creates or edits a draft (or a returned requisition); `submitRequisition`
 *   writes its first revision and opens the Approval Case of `recruiting.requisition`, or, when the
 *   Organization does not require approval, leaves it for a holder of
 *   `huvela.recruiting.requisitions_manage` to `authoriseRequisitionDirectly`.
 * - `amendRequisition` writes a new revision. A material amendment of an authorised requisition
 *   waits for approval while the authorised terms stay in force (its new Slots are `pending`); an
 *   immaterial one takes effect at once. Fewer Slots withdraw free ones, never one an offer holds.
 * - `cancelRequisition` withdraws every Slot not consumed (refused while an offer holds one);
 *   `freezeRequisition` and `unfreezeRequisition` stop and resume new offers.
 *
 * A manager acts for the units they head or manage people in; a specialist inside the Grants that
 * give them `huvela.recruiting.requisitions_manage`. Each change is audited and every Slot change
 * is a Slot event. Positions are not linked yet: while `org` has no Position records, a Slot
 * reserves headcount on the requisition alone and leaves `position_id` empty.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { OPEN_CASE_STATES, type Resolution, cancelCase, caseState, defineRequestType, openCase } from '../../../kernel/approvals';
import { type AuditChange, type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineTransactionState } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { nextNumber } from '../../../kernel/numbering';
import { publish } from '../../../kernel/outbox';
import { type RelationshipKind, RELATIONSHIP_KINDS, people } from '../../../kernel/people-port';
import { getEstablishment } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { checkPlacement, resolveStructure } from '../../org';
import { actorId, groupErrors, text } from '../configuration/errors';
import { REQUISITIONS_MANAGE, REQUISITIONS_PAGE, REQUISITIONS_REQUEST, RECRUITING_LEAD_PROFILE, recruitingToday } from '../configuration/kinds';
import { settingsOf } from '../configuration/settings';
import { type SlotLike, cancellation, nextOrdinals, pendingToDrop, resize, toAuthorise } from './domain/slots';
import { type MaterialChange, PAY_PERIODS, type PayPeriod, REQUISITION_KINDS, type RequisitionKind, type RequisitionTerms, budgetProblem, materialChanges, validityProblem } from './domain/terms';
import { requisitionAmended, requisitionAuthorised, requisitionCancelled, requisitionSubmitted } from './events';
import { REQUISITION_REQUEST_TYPE, requisitionKind, requisitionSeries } from './kinds';
import { payRangeFor, planCapacityFor } from './ports';
import { covers, grantScopes, managedUnits } from './scope';
import { type AuthorisationMeans, recruitingRequisition, recruitingRequisitionRevision, recruitingRequisitionSlot, recruitingSlotEvent } from './schema';

const { refuse, notFound, noPermission } = groupErrors('requisitions');

export type RequisitionRow = typeof recruitingRequisition.$inferSelect;
export type SlotRow = typeof recruitingRequisitionSlot.$inferSelect;

/** The terms a form sends: a draft, an amendment and the demo write the same shape. */
export interface RequisitionTermsInput {
  readonly title: string;
  readonly justification?: string | null;
  readonly legalEntityId: Id;
  readonly establishmentId?: Id | null;
  readonly unitId: Id;
  readonly jobId: Id;
  readonly kind: RequisitionKind;
  readonly relationshipKind?: RelationshipKind | null;
  readonly costCentreId?: Id | null;
  readonly slots: number;
  readonly budgetMin?: string | null;
  readonly budgetMax?: string | null;
  readonly currency?: string | null;
  readonly payPeriod?: PayPeriod | null;
  readonly standing?: boolean;
  readonly validUntil?: LocalDate | null;
  /** The Person who will lead the selection; default the requester. */
  readonly hiringManagerPersonId?: Id | null;
  /** The relationships a replacement replaces, one per Slot from the first. */
  readonly replacesRelationshipIds?: readonly Id[] | null;
}

export interface DraftRequisitionInput extends RequisitionTermsInput {
  /** Absent: a new draft. */
  readonly id?: Id | null;
}

export interface AmendRequisitionInput extends RequisitionTermsInput {
  readonly id: Id;
  readonly reason: string;
}

/** What a command answers: enough for the screen to reload the record. */
export interface RequisitionResult {
  readonly id: Id;
  readonly number: string;
  readonly state: RequisitionRow['state'];
  readonly pendingRevision: number | null;
  readonly version: number;
}

const resultOf = (row: RequisitionRow): RequisitionResult => ({ id: row.id, number: row.number, state: row.state, pendingRevision: row.pendingRevision, version: row.version });

const subjectOf = (row: Pick<RequisitionRow, 'id' | 'legalEntityId'>) => ({ kind: requisitionKind, id: row.id, legalEntityId: row.legalEntityId });

// ---------------------------------------------------------------------------------------------
// Reading rows

export async function findRequisition(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RequisitionRow> {
  const query = ctx.tx.select().from(recruitingRequisition).where(and(eq(recruitingRequisition.organizationId, ctx.organization.id), eq(recruitingRequisition.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('requisition');
  return row;
}

export async function slotsOf(ctx: OperationContext, requisitionIds: readonly Id[], options: { lock?: boolean } = {}): Promise<SlotRow[]> {
  if (requisitionIds.length === 0) return [];
  const query = ctx.tx.select().from(recruitingRequisitionSlot)
    .where(and(eq(recruitingRequisitionSlot.organizationId, ctx.organization.id), inArray(recruitingRequisitionSlot.requisitionId, [...requisitionIds])))
    .orderBy(asc(recruitingRequisitionSlot.ordinal));
  return options.lock ? query.for('update') : query;
}

export const termsOf = (row: Pick<RequisitionRow, keyof RequisitionTerms>): RequisitionTerms => ({
  legalEntityId: row.legalEntityId,
  establishmentId: row.establishmentId,
  unitId: row.unitId,
  jobId: row.jobId,
  kind: row.kind,
  costCentreId: row.costCentreId,
  slots: row.slots,
  budgetMin: row.budgetMin,
  budgetMax: row.budgetMax,
  currency: row.currency,
  payPeriod: row.payPeriod,
  standing: row.standing,
  validUntil: row.validUntil,
});

// ---------------------------------------------------------------------------------------------
// Who acts

export type ActingAs = 'specialist' | 'requester';

/**
 * How the actor may act on a requisition at this place: as a specialist inside a Grant for
 * `huvela.recruiting.requisitions_manage`, or as a manager of the unit. `no_access` otherwise.
 */
export async function actingAs(ctx: OperationContext, place: { legalEntityId: Id; unitId: Id }, options: { specialistOnly?: boolean } = {}): Promise<ActingAs> {
  if (covers(await grantScopes(ctx, REQUISITIONS_MANAGE), place)) return 'specialist';
  if (!options.specialistOnly && ctx.can(REQUISITIONS_REQUEST) && (await managedUnits(ctx)).has(place.unitId)) return 'requester';
  if (!ctx.can(REQUISITIONS_MANAGE) && !ctx.can(REQUISITIONS_REQUEST)) throw noPermission(REQUISITIONS_REQUEST);
  throw refuse('no_access', options.specialistOnly ? 'outside_your_grants' : 'outside_your_units', ['unitId']);
}

/** Whether the actor asked for this requisition. */
async function isRequester(ctx: OperationContext, row: RequisitionRow): Promise<boolean> {
  const personId = await linkedPersonOf(ctx);
  return (personId !== null && row.requesterPersonId === personId) || row.requestedBy === actorId(ctx);
}

/** A specialist in scope, or the requester for their own units, may change a requisition not yet authorised. */
async function mayEdit(ctx: OperationContext, row: RequisitionRow): Promise<ActingAs> {
  if (covers(await grantScopes(ctx, REQUISITIONS_MANAGE), row)) return 'specialist';
  if (ctx.can(REQUISITIONS_REQUEST) && await isRequester(ctx, row)) return 'requester';
  if (!ctx.can(REQUISITIONS_MANAGE) && !ctx.can(REQUISITIONS_REQUEST)) throw noPermission(REQUISITIONS_REQUEST);
  throw notFound('requisition');
}

// ---------------------------------------------------------------------------------------------
// Checking terms

interface CheckedTerms extends RequisitionTerms {
  readonly title: string;
  readonly justification: string | null;
  readonly relationshipKind: RelationshipKind;
  readonly hiringManagerPersonId: Id | null;
  readonly replaces: readonly Replaced[];
}

/** A relationship a replacement Slot replaces, with the anchors its row keeps. */
interface Replaced {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/** Every rule of the terms, refused with the field it is about. */
async function checkTerms(ctx: CommandContext, input: RequisitionTermsInput, acting: ActingAs | null, defaultManager: Id | null): Promise<CheckedTerms> {
  const today = recruitingToday(ctx);
  const title = text(input.title);
  if (title === null || title.length > 160) throw refuse('invalid_input', 'title_required', ['title']);
  if (!(REQUISITION_KINDS as readonly string[]).includes(input.kind)) throw refuse('invalid_input', 'kind_invalid', ['kind']);
  const relationshipKind = input.relationshipKind ?? 'employee';
  if (!(RELATIONSHIP_KINDS as readonly string[]).includes(relationshipKind)) throw refuse('invalid_input', 'relationship_kind_invalid', ['relationshipKind']);
  if (!Number.isInteger(input.slots) || input.slots < 1 || input.slots > 200) throw refuse('invalid_input', 'slots_invalid', ['slots']);
  await checkPlacement(ctx, { legalEntityId: input.legalEntityId, on: today, unitId: input.unitId, jobId: input.jobId });
  const establishmentId = input.establishmentId ?? null;
  if (establishmentId !== null) {
    const found = await getEstablishment(ctx, { id: establishmentId }).catch(() => null);
    if (!found || found.legalEntityId !== input.legalEntityId) throw refuse('invalid_input', 'establishment_unknown', ['establishmentId']);
    if (!found.active) throw refuse('domain_rule_violated', 'establishment_inactive', ['establishmentId']);
  }
  const costCentreId = input.costCentreId ?? null;
  if (costCentreId !== null) {
    const centre = (await resolveStructure(ctx, { on: today, costCentreIds: [costCentreId] })).costCentres[costCentreId];
    if (!centre || centre.standing === 'missing') throw refuse('invalid_input', 'cost_centre_unknown', ['costCentreId']);
    if (centre.standing !== 'valid') throw refuse('domain_rule_violated', 'cost_centre_inactive', ['costCentreId']);
    if (centre.legalEntityId !== null && centre.legalEntityId !== input.legalEntityId) throw refuse('invalid_input', 'cost_centre_of_another_legal_entity', ['costCentreId']);
  }
  const budget = {
    budgetMin: text(input.budgetMin),
    budgetMax: text(input.budgetMax),
    currency: text(input.currency)?.toUpperCase() ?? null,
    payPeriod: input.payPeriod ?? null,
  };
  if (budget.payPeriod !== null && !(PAY_PERIODS as readonly string[]).includes(budget.payPeriod)) throw refuse('invalid_input', 'budget_invalid', ['payPeriod']);
  const budgetIssue = budgetProblem(budget);
  if (budgetIssue) throw refuse('invalid_input', budgetIssue, [budgetIssue === 'budget_inverted' ? 'budgetMin' : 'budgetMax']);
  const standing = input.standing ?? false;
  const validUntil = input.validUntil ?? null;
  const validity = validityProblem({ standing, validUntil }, today);
  if (validity) throw refuse('invalid_input', validity, ['validUntil']);
  const hiringManagerPersonId = input.hiringManagerPersonId ?? defaultManager;
  if (hiringManagerPersonId !== null && hiringManagerPersonId !== defaultManager) {
    const working = await people(ctx).relationshipsOf(ctx, { personId: hiringManagerPersonId, on: today });
    if (working.length === 0) throw refuse('invalid_input', 'hiring_manager_unknown', ['hiringManagerPersonId']);
  }
  const replacedIds = [...new Set(input.replacesRelationshipIds ?? [])];
  if (replacedIds.length > 0 && input.kind !== 'replacement') throw refuse('invalid_input', 'replacement_only', ['replacesRelationshipIds']);
  if (replacedIds.length > input.slots) throw refuse('invalid_input', 'more_replaced_than_slots', ['replacesRelationshipIds']);
  const replaces: Replaced[] = [];
  for (const relationshipId of replacedIds) {
    const facts = await people(ctx).employment(ctx, { relationshipId });
    if (!facts) throw refuse('invalid_input', 'replaced_relationship_unknown', ['replacesRelationshipIds']);
    replaces.push({ relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId });
    // Naming who is replaced records an employment fact about them: the manager's line or the specialist's Grant must reach it.
    if (acting === null) continue;
    await authorize(ctx, {
      capability: acting === 'specialist' ? REQUISITIONS_MANAGE : REQUISITIONS_REQUEST,
      subject: { personId: facts.personId, relationshipId, legalEntityId: facts.legalEntityId },
      classes: ['employment'],
    });
  }
  return {
    title,
    justification: text(input.justification),
    legalEntityId: input.legalEntityId,
    establishmentId,
    unitId: input.unitId,
    jobId: input.jobId,
    kind: input.kind,
    relationshipKind,
    costCentreId,
    slots: input.slots,
    ...budget,
    standing,
    validUntil,
    hiringManagerPersonId,
    replaces,
  };
}

const termValues = (terms: CheckedTerms) => ({
  legalEntityId: terms.legalEntityId,
  establishmentId: terms.establishmentId,
  unitId: terms.unitId,
  jobId: terms.jobId,
  kind: terms.kind,
  relationshipKind: terms.relationshipKind,
  costCentreId: terms.costCentreId,
  slots: terms.slots,
  budgetMin: terms.budgetMin,
  budgetMax: terms.budgetMax,
  currency: terms.currency,
  payPeriod: terms.payPeriod,
  standing: terms.standing,
  validUntil: terms.validUntil,
});

// ---------------------------------------------------------------------------------------------
// Slots

/**
 * The Slot rows, Slot events and revisions a command wrote, named in the requisition's next audit
 * event: each is part of the requisition change the event records.
 */
const slotChanges = defineTransactionState('recruiting.slotChanges', () => ({ changes: [] as AuditChange[] }));

async function slotEvent(ctx: CommandContext, slot: Pick<SlotRow, 'id' | 'requisitionId'>, kind: (typeof recruitingSlotEvent.$inferInsert)['kind'], options: { reason?: string | null; offerId?: Id | null } = {}): Promise<void> {
  const [event] = await ctx.tx.insert(recruitingSlotEvent).values({
    organizationId: ctx.organization.id,
    slotId: slot.id,
    requisitionId: slot.requisitionId,
    kind,
    reason: options.reason ?? null,
    at: ctx.clock.now(),
    offerId: options.offerId ?? null,
    recordedBy: actorId(ctx),
  }).returning({ id: recruitingSlotEvent.id });
  slotChanges.of(ctx).changes.push({ table: recruitingSlotEvent, id: event!.id, fields: [{ column: recruitingSlotEvent.kind, to: kind }] });
}

/** Moves Slots to a state, with a Slot event of `event` for each (none for a draft's own pending Slots). */
async function moveSlots(ctx: CommandContext, slots: readonly SlotRow[], ids: readonly Id[], state: SlotRow['state'], event: (typeof recruitingSlotEvent.$inferInsert)['kind'] | null, reason: string | null = null): Promise<void> {
  for (const slot of slots.filter(item => ids.includes(item.id))) {
    await ctx.tx.update(recruitingRequisitionSlot).set({ state, version: slot.version + 1 })
      .where(and(eq(recruitingRequisitionSlot.organizationId, ctx.organization.id), eq(recruitingRequisitionSlot.id, slot.id)));
    slotChanges.of(ctx).changes.push({ table: recruitingRequisitionSlot, id: slot.id, fields: [{ column: recruitingRequisitionSlot.state, from: slot.state, to: state }] });
    if (event) await slotEvent(ctx, slot, event, { reason });
  }
}

/** Adds `count` pending Slots after every existing one; the first replaced relationships go on the first new Slots. */
async function addSlots(ctx: CommandContext, requisitionId: Id, existing: readonly SlotLike[], count: number, replaces: readonly Replaced[] = []): Promise<void> {
  if (count <= 0) return;
  const added = await ctx.tx.insert(recruitingRequisitionSlot).values(nextOrdinals(existing, count).map((ordinal, index) => ({
    organizationId: ctx.organization.id,
    requisitionId,
    ordinal,
    replacesRelationshipId: replaces[index]?.relationshipId ?? null,
    replacesPersonId: replaces[index]?.personId ?? null,
    replacesLegalEntityId: replaces[index]?.legalEntityId ?? null,
  }))).returning({ id: recruitingRequisitionSlot.id });
  for (const slot of added) {
    slotChanges.of(ctx).changes.push({ table: recruitingRequisitionSlot, id: slot.id, fields: [{ column: recruitingRequisitionSlot.state, to: 'pending' }, recruitingRequisitionSlot.replacesRelationshipId] });
  }
}

/** A draft's Slots are its own until submitted: rewritten as a whole, with the replaced relationships from the first. */
async function rewriteDraftSlots(ctx: CommandContext, requisitionId: Id, count: number, replaces: readonly Replaced[]): Promise<void> {
  await ctx.tx.delete(recruitingRequisitionSlot)
    .where(and(eq(recruitingRequisitionSlot.organizationId, ctx.organization.id), eq(recruitingRequisitionSlot.requisitionId, requisitionId)));
  await addSlots(ctx, requisitionId, [], count, replaces);
}

/** Resizes the live Slots to `target`: new Slots are pending; the ones withdrawn get a Slot event when they were ever authorised. */
async function resizeSlots(ctx: CommandContext, requisitionId: Id, target: number, reason: string | null): Promise<void> {
  const slots = await slotsOf(ctx, [requisitionId], { lock: true });
  const plan = resize(slots, target);
  if ('refused' in plan) throw refuse('domain_rule_violated', plan.refused, ['slots']);
  await addSlots(ctx, requisitionId, slots, plan.add);
  for (const slot of slots.filter(item => plan.withdraw.includes(item.id))) {
    await moveSlots(ctx, slots, [slot.id], 'withdrawn', slot.state === 'pending' ? null : 'withdrawn', reason);
  }
}

// ---------------------------------------------------------------------------------------------
// Writing a requisition

async function update(ctx: CommandContext, row: RequisitionRow, values: Partial<typeof recruitingRequisition.$inferInsert>): Promise<RequisitionRow> {
  const [updated] = await ctx.tx.update(recruitingRequisition).set({ ...values, version: row.version + 1 })
    .where(and(eq(recruitingRequisition.organizationId, ctx.organization.id), eq(recruitingRequisition.id, row.id))).returning();
  return updated!;
}

/** The requisition's audit event, naming the Slot rows and events and the revision the command wrote. */
async function audit(ctx: CommandContext, row: RequisitionRow, action: string, fields: readonly AuditField[] = [], reason?: string | null): Promise<void> {
  const pending = slotChanges.of(ctx);
  const changes: AuditChange[] = [...(fields.length > 0 ? [{ table: recruitingRequisition, id: row.id, fields }] : []), ...pending.changes];
  pending.changes = [];
  await recordAuditEvent(ctx, {
    action: `recruiting.requisition.${action}`,
    subject: subjectOf(row),
    ...(reason ? { reason } : {}),
    ...(changes.length > 0 ? { changes } : {}),
  });
}

/** Cancels the requisition's Approval Case when it is still open. */
async function cancelOpenCase(ctx: CommandContext, caseId: Id | null, reason: string): Promise<void> {
  if (caseId === null) return;
  const status = await caseState(ctx, { caseId });
  if (status && (OPEN_CASE_STATES as readonly string[]).includes(status.state)) await cancelCase(ctx, { caseId, reason });
}

/**
 * Writes a draft: new, or an edit of `existing` (a draft or returned requisition). `acting` is how
 * the command found the actor may act (`null` for the demo, which names the requester itself).
 */
export async function writeDraft(
  ctx: CommandContext,
  input: RequisitionTermsInput & { readonly newId?: Id; readonly requesterPersonId?: Id | null },
  acting: ActingAs | null,
  existing: RequisitionRow | null = null,
): Promise<RequisitionRow> {
  if (existing) {
    if (existing.state !== 'draft' && existing.state !== 'returned') throw refuse('domain_rule_violated', 'not_a_draft');
    const terms = await checkTerms(ctx, input, acting, existing.requesterPersonId);
    const row = await update(ctx, existing, { title: terms.title, justification: terms.justification, ...termValues(terms), hiringManagerPersonId: terms.hiringManagerPersonId });
    await rewriteDraftSlots(ctx, row.id, terms.slots, terms.replaces);
    await audit(ctx, row, 'changed', [{ column: recruitingRequisition.slots, from: existing.slots, to: terms.slots }, recruitingRequisition.title]);
    return row;
  }
  const requesterPersonId = input.requesterPersonId !== undefined ? input.requesterPersonId : await linkedPersonOf(ctx);
  const terms = await checkTerms(ctx, input, acting, requesterPersonId);
  const number = await nextNumber(ctx, requisitionSeries, { year: LocalDate.parts(recruitingToday(ctx)).year });
  const [row] = await ctx.tx.insert(recruitingRequisition).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    number,
    title: terms.title,
    justification: terms.justification,
    ...termValues(terms),
    requesterPersonId,
    requestedBy: actorId(ctx),
    hiringManagerPersonId: terms.hiringManagerPersonId,
  }).returning();
  await rewriteDraftSlots(ctx, row!.id, terms.slots, terms.replaces);
  await audit(ctx, row!, 'drafted', [{ column: recruitingRequisition.number, to: number }, { column: recruitingRequisition.slots, to: terms.slots }, { column: recruitingRequisition.kind, to: terms.kind }]);
  return row!;
}

/** Writes the next revision of the requisition with the terms now on its row (or `terms`), and the range snapshot. */
async function writeRevision(ctx: CommandContext, row: RequisitionRow, terms: RequisitionTerms & { relationshipKind: RelationshipKind }, changes: readonly MaterialChange[], reason: string | null): Promise<number> {
  const revision = row.currentRevision + 1;
  const range = await payRangeFor(ctx, { legalEntityId: terms.legalEntityId, establishmentId: terms.establishmentId, jobId: terms.jobId, relationshipKind: terms.relationshipKind, on: recruitingToday(ctx) });
  const [written] = await ctx.tx.insert(recruitingRequisitionRevision).values({
    organizationId: ctx.organization.id,
    requisitionId: row.id,
    revision,
    legalEntityId: terms.legalEntityId,
    establishmentId: terms.establishmentId,
    unitId: terms.unitId,
    jobId: terms.jobId,
    kind: terms.kind,
    relationshipKind: terms.relationshipKind,
    costCentreId: terms.costCentreId,
    slots: terms.slots,
    budgetMin: terms.budgetMin,
    budgetMax: terms.budgetMax,
    currency: terms.currency,
    payPeriod: terms.payPeriod,
    standing: terms.standing,
    validUntil: terms.validUntil,
    materialChanges: [...changes],
    amendmentReason: reason,
    rangeReference: range?.reference ?? null,
    rangeVersion: range?.version ?? null,
    rangeMin: range?.min ?? null,
    rangeMax: range?.max ?? null,
    rangeCurrency: range?.currency ?? null,
    rangePayPeriod: range?.payPeriod ?? null,
    submittedBy: actorId(ctx),
  }).returning({ id: recruitingRequisitionRevision.id });
  slotChanges.of(ctx).changes.push({ table: recruitingRequisitionRevision, id: written!.id, fields: [{ column: recruitingRequisitionRevision.revision, to: revision }, { column: recruitingRequisitionRevision.slots, to: terms.slots }] });
  return revision;
}

/** The terms of one revision. */
async function revisionTerms(ctx: OperationContext, requisitionId: Id, revision: number): Promise<typeof recruitingRequisitionRevision.$inferSelect> {
  const [found] = await ctx.tx.select().from(recruitingRequisitionRevision).where(and(
    eq(recruitingRequisitionRevision.organizationId, ctx.organization.id),
    eq(recruitingRequisitionRevision.requisitionId, requisitionId),
    eq(recruitingRequisitionRevision.revision, revision),
  ));
  if (!found) throw notFound('requisition');
  return found;
}

/** Opens (or amends) the Approval Case of a revision. */
async function routeForApproval(ctx: CommandContext, row: RequisitionRow, revision: number, terms: RequisitionTerms): Promise<Id> {
  const enforcement = (await settingsOf(ctx)).planEnforcement;
  const capacity = enforcement === 'off' ? 'unavailable' : await planCapacityFor(ctx, { ...terms, requisitionId: row.id, fte: String(terms.slots), on: recruitingToday(ctx) });
  const opened = await openCase(ctx, {
    requestType: REQUISITION_REQUEST_TYPE,
    subject: subjectOf(row),
    revision: String(revision),
    facts: {
      legal_entity: terms.legalEntityId,
      unit: terms.unitId,
      job: terms.jobId,
      kind: terms.kind,
      slots: terms.slots,
      budget_ceiling: terms.budgetMax === null ? null : Number(terms.budgetMax),
      standing: terms.standing,
      outside_plan: enforcement === 'require' && capacity === 'exceeds',
    },
    ...(row.requesterPersonId ? { requesterPersonId: row.requesterPersonId } : {}),
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_decider');
  return opened.caseId;
}

/** Puts a revision in force: the requisition is authorised, its pending Slots free. */
async function authoriseRevision(ctx: CommandContext, row: RequisitionRow, revision: number, means: AuthorisationMeans): Promise<RequisitionRow> {
  const terms = await revisionTerms(ctx, row.id, revision);
  const enforcement = (await settingsOf(ctx)).planEnforcement;
  const capacity = enforcement === 'off' ? null : await planCapacityFor(ctx, { legalEntityId: terms.legalEntityId, unitId: terms.unitId, jobId: terms.jobId, costCentreId: terms.costCentreId, requisitionId: row.id, fte: String(terms.slots), on: recruitingToday(ctx) });
  const updated = await update(ctx, row, {
    ...termsColumns(terms),
    state: 'authorised',
    authorisedRevision: revision,
    pendingRevision: null,
    authorisationMeans: means,
    authorisedBy: actorId(ctx),
    authorisedAt: ctx.clock.now(),
  });
  await resizeSlots(ctx, row.id, terms.slots, null);
  const slots = await slotsOf(ctx, [row.id], { lock: true });
  const newlyAuthorised = toAuthorise(slots);
  await moveSlots(ctx, slots, newlyAuthorised, 'authorised', 'authorised');
  if (newlyAuthorised.length > 0 && terms.costCentreId !== null) {
    await ctx.tx.update(recruitingRequisitionSlot).set({ costCentreId: terms.costCentreId }).where(and(eq(recruitingRequisitionSlot.organizationId, ctx.organization.id), inArray(recruitingRequisitionSlot.id, [...newlyAuthorised])));
  }
  await audit(ctx, updated, 'authorised', [
    { column: recruitingRequisition.state, from: row.state, to: 'authorised' },
    { column: recruitingRequisition.authorisationMeans, to: means },
    { column: recruitingRequisition.authorisedRevision, from: row.authorisedRevision, to: revision },
  ], capacity === null ? undefined : `plan_capacity:${capacity}`);
  await publish(ctx, requisitionAuthorised, {
    subject: subjectOf(updated),
    legalEntityId: updated.legalEntityId,
    data: { requisitionId: updated.id, legalEntityId: updated.legalEntityId, unitId: updated.unitId, revision, means, slots: terms.slots },
  });
  return updated;
}

const termsColumns = (terms: typeof recruitingRequisitionRevision.$inferSelect) => ({
  legalEntityId: terms.legalEntityId,
  establishmentId: terms.establishmentId,
  unitId: terms.unitId,
  jobId: terms.jobId,
  kind: terms.kind,
  relationshipKind: terms.relationshipKind,
  costCentreId: terms.costCentreId,
  slots: terms.slots,
  budgetMin: terms.budgetMin,
  budgetMax: terms.budgetMax,
  currency: terms.currency,
  payPeriod: terms.payPeriod,
  standing: terms.standing,
  validUntil: terms.validUntil,
});

/** Drops an amendment that was refused, returned or abandoned: the authorised terms stay, its new Slots go. */
async function abandonAmendment(ctx: CommandContext, row: RequisitionRow, why: 'rejected' | 'returned' | 'superseded' | 'withdrawn'): Promise<RequisitionRow> {
  const slots = await slotsOf(ctx, [row.id], { lock: true });
  await moveSlots(ctx, slots, pendingToDrop(slots), 'withdrawn', null);
  const updated = await update(ctx, row, { pendingRevision: null, approvalCaseId: why === 'superseded' ? row.approvalCaseId : null });
  await audit(ctx, updated, 'amendment_dropped', [{ column: recruitingRequisition.pendingRevision, from: row.pendingRevision, to: null }], why);
  return updated;
}

/** Submits a draft: its first revision, then the approval route or the wait for direct authorisation. */
export async function writeSubmission(ctx: CommandContext, row: RequisitionRow): Promise<RequisitionRow> {
  if (row.state !== 'draft' && row.state !== 'returned') throw refuse('domain_rule_violated', 'not_a_draft');
  const revision = await writeRevision(ctx, row, { ...termsOf(row), relationshipKind: row.relationshipKind }, [], null);
  const required = (await settingsOf(ctx)).requisitionApproval === 'required';
  const caseId = required ? await routeForApproval(ctx, row, revision, termsOf(row)) : null;
  const updated = await update(ctx, row, { state: 'pending_approval', currentRevision: revision, approvalCaseId: caseId });
  await audit(ctx, updated, 'submitted', [{ column: recruitingRequisition.state, from: row.state, to: 'pending_approval' }, { column: recruitingRequisition.currentRevision, to: revision }]);
  await publish(ctx, requisitionSubmitted, {
    subject: subjectOf(updated),
    legalEntityId: updated.legalEntityId,
    data: { requisitionId: updated.id, legalEntityId: updated.legalEntityId, unitId: updated.unitId, revision },
  });
  return updated;
}

/** Writes an amendment; the command and the demo come here. */
export async function writeAmendment(ctx: CommandContext, row: RequisitionRow, input: AmendRequisitionInput, acting: ActingAs | null): Promise<RequisitionRow> {
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (row.state !== 'pending_approval' && row.state !== 'authorised') throw refuse('domain_rule_violated', 'not_amendable');
  const terms = await checkTerms(ctx, input, acting, row.hiringManagerPersonId);
  const texts = { title: terms.title, justification: terms.justification, hiringManagerPersonId: terms.hiringManagerPersonId };
  const required = (await settingsOf(ctx)).requisitionApproval === 'required';

  // Never authorised: the terms on the row are the request's own; the new revision replaces the one under approval.
  if (row.state === 'pending_approval') {
    const revision = await writeRevision(ctx, row, terms, [], reason);
    const caseId = required ? await routeForApproval(ctx, row, revision, terms) : null;
    const updated = await update(ctx, row, { ...texts, ...termValues(terms), currentRevision: revision, approvalCaseId: caseId });
    await rewriteDraftSlots(ctx, row.id, terms.slots, terms.replaces);
    await audit(ctx, updated, 'amended', [{ column: recruitingRequisition.currentRevision, from: row.currentRevision, to: revision }, { column: recruitingRequisition.slots, from: row.slots, to: terms.slots }], reason);
    await publish(ctx, requisitionAmended, {
      subject: subjectOf(updated),
      legalEntityId: updated.legalEntityId,
      data: { requisitionId: updated.id, legalEntityId: updated.legalEntityId, unitId: updated.unitId, revision, material: true },
    });
    return updated;
  }

  const changes = materialChanges(termsOf(row), terms);
  const revision = await writeRevision(ctx, row, terms, changes, reason);
  let current = row;
  let updated: RequisitionRow;
  if (changes.length === 0) {
    // Immaterial: the new terms are in force at once, and an amendment still waiting is superseded.
    if (current.pendingRevision !== null) {
      await cancelOpenCase(ctx, current.approvalCaseId, reason);
      current = await abandonAmendment(ctx, current, 'superseded');
    }
    updated = await update(ctx, current, { ...texts, ...termValues(terms), currentRevision: revision, authorisedRevision: revision, pendingRevision: null, approvalCaseId: null });
    await resizeSlots(ctx, row.id, terms.slots, reason);
  }
  else {
    // Material: the authorised terms stay in force; the new Slots wait, pending, for approval.
    if (current.pendingRevision !== null) current = await abandonAmendment(ctx, current, 'superseded');
    const caseId = required ? await routeForApproval(ctx, current, revision, terms) : null;
    updated = await update(ctx, current, { ...texts, currentRevision: revision, pendingRevision: revision, approvalCaseId: caseId });
    const slots = await slotsOf(ctx, [row.id], { lock: true });
    const live = slots.filter(slot => slot.state !== 'withdrawn').length;
    if (terms.slots > live) await addSlots(ctx, row.id, slots, terms.slots - live);
  }
  await audit(ctx, updated, 'amended', [
    { column: recruitingRequisition.currentRevision, from: row.currentRevision, to: revision },
    { column: recruitingRequisition.pendingRevision, from: row.pendingRevision, to: updated.pendingRevision },
  ], reason);
  await publish(ctx, requisitionAmended, {
    subject: subjectOf(updated),
    legalEntityId: updated.legalEntityId,
    data: { requisitionId: updated.id, legalEntityId: updated.legalEntityId, unitId: updated.unitId, revision, material: changes.length > 0 },
  });
  return updated;
}

/** Authorises directly, where the Organization does not require approval; the command and the demo come here. */
export async function writeDirectAuthorisation(ctx: CommandContext, row: RequisitionRow): Promise<RequisitionRow> {
  if ((await settingsOf(ctx)).requisitionApproval === 'required') throw refuse('domain_rule_violated', 'approval_required');
  const current = row.state === 'draft' || row.state === 'returned' ? await writeSubmission(ctx, row) : row;
  if (current.state === 'pending_approval') return authoriseRevision(ctx, current, current.currentRevision, 'direct');
  if (current.state === 'authorised' && current.pendingRevision !== null) return authoriseRevision(ctx, current, current.pendingRevision, 'direct');
  throw refuse('domain_rule_violated', 'nothing_to_authorise');
}

/** Cancels a requisition: every Slot not consumed is withdrawn; refused while an offer holds a Slot. */
export async function writeCancellation(ctx: CommandContext, row: RequisitionRow, reason: string): Promise<RequisitionRow> {
  if (row.state === 'cancelled' || row.state === 'rejected') throw refuse('domain_rule_violated', 'requisition_closed');
  const slots = await slotsOf(ctx, [row.id], { lock: true });
  const plan = cancellation(slots);
  if ('refused' in plan) throw refuse('domain_rule_violated', plan.refused);
  for (const slot of slots.filter(item => plan.withdraw.includes(item.id))) {
    await moveSlots(ctx, slots, [slot.id], 'withdrawn', slot.state === 'pending' ? null : 'withdrawn', reason);
  }
  await cancelOpenCase(ctx, row.approvalCaseId, reason);
  const updated = await update(ctx, row, { state: 'cancelled', cancelledReason: reason, pendingRevision: null, frozen: false, frozenReason: null });
  await audit(ctx, updated, 'cancelled', [{ column: recruitingRequisition.state, from: row.state, to: 'cancelled' }, recruitingRequisition.cancelledReason], reason);
  await publish(ctx, requisitionCancelled, {
    subject: subjectOf(updated),
    legalEntityId: updated.legalEntityId,
    data: { requisitionId: updated.id, legalEntityId: updated.legalEntityId, unitId: updated.unitId, revision: updated.currentRevision },
  });
  return updated;
}

// ---------------------------------------------------------------------------------------------
// The approval

async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  if (resolution.state === 'cancelled') return;
  const row = await findRequisition(ctx, resolution.subject.id, { lock: true }).catch(() => null);
  if (!row) return;
  const revision = Number(resolution.revision);
  if (row.state === 'pending_approval' && revision === row.currentRevision) {
    if (resolution.state === 'approved') {
      await authoriseRevision(ctx, row, revision, 'approval');
      return;
    }
    const next = resolution.state === 'rejected' ? 'rejected' : resolution.state === 'withdrawn' ? 'draft' : 'returned';
    const updated = await update(ctx, row, { state: next, approvalCaseId: resolution.state === 'returned' ? row.approvalCaseId : null });
    if (next === 'rejected') {
      const slots = await slotsOf(ctx, [row.id], { lock: true });
      await moveSlots(ctx, slots, pendingToDrop(slots), 'withdrawn', null);
    }
    await audit(ctx, updated, next, [{ column: recruitingRequisition.state, from: row.state, to: next }]);
    return;
  }
  if (row.state === 'authorised' && row.pendingRevision === revision) {
    if (resolution.state === 'approved') await authoriseRevision(ctx, row, revision, 'approval');
    else await abandonAmendment(ctx, row, resolution.state === 'rejected' ? 'rejected' : resolution.state === 'returned' ? 'returned' : 'withdrawn');
  }
}

export const requisitionRequestType = defineRequestType({
  key: REQUISITION_REQUEST_TYPE,
  labelKey: 'huvela.recruiting.requisitions.request_type',
  subjectKind: requisitionKind,
  facts: { legal_entity: 'legal_entity', unit: 'text', job: 'text', kind: 'code', slots: 'number', budget_ceiling: 'number', standing: 'boolean', outside_plan: 'boolean' },
  defaultRoute: {
    stages: [
      {
        key: 'recruiting_lead',
        label: 'huvela.recruiting.requisitions.stages.recruiting_lead',
        approvers: [{ kind: 'profile_holders', profile: RECRUITING_LEAD_PROFILE }],
        quorum: { kind: 'any' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  },
  link: subject => `${REQUISITIONS_PAGE}/${subject.id}`,
  onResolved,
});

// ---------------------------------------------------------------------------------------------
// Commands

/** Creates or edits a draft requisition, for one's own units or inside one's Grants. */
export const draftRequisition = defineCommand('recruiting.draftRequisition', async (ctx, input: DraftRequisitionInput): Promise<RequisitionResult> => {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_REQUEST);
  if (!input.id) return resultOf(await writeDraft(ctx, input, await actingAs(ctx, input)));
  const existing = await findRequisition(ctx, input.id, { lock: true });
  ctx.expectVersion(existing.version);
  const acting = await mayEdit(ctx, existing);
  // A manager keeps to their own units; anyone moving the requisition must reach the new place.
  if (acting === 'requester' || existing.unitId !== input.unitId || existing.legalEntityId !== input.legalEntityId) await actingAs(ctx, input, { specialistOnly: acting === 'specialist' });
  return resultOf(await writeDraft(ctx, input, acting, existing));
});

/** Submits a draft or returned requisition for approval (or for direct authorisation). */
export const submitRequisition = defineCommand('recruiting.submitRequisition', async (ctx, input: { id: Id }): Promise<RequisitionResult> => {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_REQUEST);
  const row = await findRequisition(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await mayEdit(ctx, row);
  return resultOf(await writeSubmission(ctx, row));
});

/** Amends a submitted or authorised requisition with a reason; a material amendment goes back to approval. */
export const amendRequisition = defineCommand('recruiting.amendRequisition', async (ctx, input: AmendRequisitionInput): Promise<RequisitionResult> => {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_REQUEST);
  const row = await findRequisition(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const acting = await mayEdit(ctx, row);
  if (acting === 'requester' || row.unitId !== input.unitId || row.legalEntityId !== input.legalEntityId) await actingAs(ctx, input, { specialistOnly: acting === 'specialist' });
  return resultOf(await writeAmendment(ctx, row, input, acting));
});

/** Authorises a requisition (or its waiting amendment) directly, where approval is not required. */
export const authoriseRequisitionDirectly = defineCommand('recruiting.authoriseRequisitionDirectly', async (ctx, input: { id: Id }): Promise<RequisitionResult> => {
  if (!ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_MANAGE);
  const row = await findRequisition(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (!covers(await grantScopes(ctx, REQUISITIONS_MANAGE), row)) throw notFound('requisition');
  return resultOf(await writeDirectAuthorisation(ctx, row));
});

/** Cancels a requisition with a reason. */
export const cancelRequisition = defineCommand('recruiting.cancelRequisition', async (ctx, input: { id: Id; reason: string }): Promise<RequisitionResult> => {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_REQUEST);
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findRequisition(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const acting = await mayEdit(ctx, row);
  if (acting === 'requester' && row.state === 'authorised') throw refuse('no_access', 'cancel_needs_recruiting');
  return resultOf(await writeCancellation(ctx, row, reason));
});

/** Freezes an authorised requisition: no new offers, the pipeline goes on. */
export const freezeRequisition = defineCommand('recruiting.freezeRequisition', async (ctx, input: { id: Id; reason: string }): Promise<RequisitionResult> => {
  if (!ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_MANAGE);
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findRequisition(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (!covers(await grantScopes(ctx, REQUISITIONS_MANAGE), row)) throw notFound('requisition');
  return resultOf(await writeFreeze(ctx, row, reason));
});

/** Writes a freeze; the command and the demo come here. */
export async function writeFreeze(ctx: CommandContext, row: RequisitionRow, reason: string): Promise<RequisitionRow> {
  if (row.state !== 'authorised') throw refuse('domain_rule_violated', 'not_authorised');
  if (row.frozen) throw refuse('domain_rule_violated', 'already_frozen');
  const updated = await update(ctx, row, { frozen: true, frozenReason: reason });
  await audit(ctx, updated, 'frozen', [{ column: recruitingRequisition.frozen, from: false, to: true }, { column: recruitingRequisition.frozenReason }], reason);
  return updated;
}

/** Lifts a freeze. */
export const unfreezeRequisition = defineCommand('recruiting.unfreezeRequisition', async (ctx, input: { id: Id }): Promise<RequisitionResult> => {
  if (!ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_MANAGE);
  const row = await findRequisition(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (!covers(await grantScopes(ctx, REQUISITIONS_MANAGE), row)) throw notFound('requisition');
  if (!row.frozen) throw refuse('domain_rule_violated', 'not_frozen');
  const updated = await update(ctx, row, { frozen: false, frozenReason: null });
  await audit(ctx, updated, 'unfrozen', [{ column: recruitingRequisition.frozen, from: true, to: false }]);
  return resultOf(updated);
});
