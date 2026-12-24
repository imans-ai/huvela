import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { authorize } from '../../../kernel/access';
import { cancelCase, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, type CommandContext, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { HuvelaError } from '../../../kernel/errors';
import { type CandidacyRow, managedCandidacy } from '../candidacies/access';
import { recordOfferHire, undoOfferHire, writeClose } from '../candidacies/candidacies';
import { advancedCandidacies } from '../candidacies/ports';
import { recruitingCandidacy } from '../candidacies/schema';
import { closeReasons } from '../configuration/close-reasons';
import { recruitingToday, RECRUITING_CONFIGURE } from '../configuration/kinds';
import { findOpening, liveStages } from '../openings/openings';
import { findRequisition } from '../requisitions/requisitions';
import { consumeSlot, lockSlot, releaseSlot, reserveSlot } from '../requisitions/slots';
import { peopleOfferHandover } from './handover';
import { storeEvidence, writeLetter } from './letter';
import { registeredOfferHandover } from './ports';
import { OPEN_STATES, recruitingOffer, recruitingOfferRevision, recruitingOfferSettings } from './schema';
import { AUTHORIZE, MANAGE, PAGE, type OfferInput, type OfferTerms, checkBudget, needsApproval, noPermission, rangePosition, refuse, requiredReason, shapeTerms } from './terms';

export const offerKind = defineSubjectKind('recruiting_offer');
const settingsKind = defineSubjectKind('recruiting_offer_settings');
export { settingsKind as offerSettingsKind };
const REQUEST = 'recruiting.offer';
const LEAD = 'recruiting.lead';
const subject = (id: Id) => ({ kind: offerKind, id });
const handover = () => registeredOfferHandover() ?? peopleOfferHandover;
const notFound = () => new HuvelaError('not_found', { params: { subject: 'offer' }, message: 'recruiting: no offer' });

const eventShape = z.object({ offerId: Id.schema, candidacyId: Id.schema, openingId: Id.schema });
export const offerEvents = {
  accepted: defineEventType('recruiting.offer.accepted.v1', eventShape),
  declined: defineEventType('recruiting.offer.declined.v1', eventShape),
  expired: defineEventType('recruiting.offer.expired.v1', eventShape),
  voided: defineEventType('recruiting.offer.voided.v1', eventShape),
};
export const offerExpiry = defineWorkKind('recruiting.offerExpiry', z.object({ id: Id.schema, revision: z.number().int() }));

export type OfferRow = typeof recruitingOffer.$inferSelect;
export type OfferResult = Pick<OfferRow, 'id' | 'version' | 'state' | 'revision' | 'approvalCaseId'>;
const result = ({ id, version, state, revision, approvalCaseId }: OfferRow): OfferResult => ({ id, version, state, revision, approvalCaseId });

export async function findOffer(ctx: OperationContext, id: Id, lock = false): Promise<OfferRow> {
  const query = ctx.tx.select().from(recruitingOffer).where(and(eq(recruitingOffer.organizationId, ctx.organization.id), eq(recruitingOffer.id, id)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw notFound();
  return row;
}

export async function currentTerms(ctx: OperationContext, row: OfferRow): Promise<OfferTerms> {
  const [revision] = await ctx.tx.select({ terms: recruitingOfferRevision.terms }).from(recruitingOfferRevision)
    .where(and(eq(recruitingOfferRevision.organizationId, ctx.organization.id), eq(recruitingOfferRevision.offerId, row.id), eq(recruitingOfferRevision.revision, row.revision)));
  if (!revision) throw notFound();
  return revision.terms;
}

async function readApprovalSetting(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(recruitingOfferSettings).where(eq(recruitingOfferSettings.organizationId, ctx.organization.id));
  return row;
}

export const saveOfferApproval = defineCommand('recruiting.saveOfferApproval', async (ctx, input: { approval: 'always' | 'never' }) => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  if (input.approval !== 'always' && input.approval !== 'never') throw refuse('invalid_input', 'approval_invalid');
  const before = await readApprovalSetting(ctx);
  ctx.expectVersion(before?.version ?? 0);
  const [saved] = await ctx.tx.insert(recruitingOfferSettings).values({ organizationId: ctx.organization.id, approval: input.approval })
    .onConflictDoUpdate({ target: recruitingOfferSettings.organizationId, set: { approval: input.approval, version: (before?.version ?? 0) + 1 } }).returning();
  await recordAuditEvent(ctx, { action: 'recruiting.offer_settings.saved', subject: { kind: settingsKind, id: saved!.id },
    changes: [{ table: recruitingOfferSettings, id: saved!.id, fields: [{ column: recruitingOfferSettings.approval, from: before?.approval ?? 'always', to: input.approval }] }] });
  return { approval: saved!.approval, version: saved!.version };
});

async function auditedUpdate(ctx: CommandContext, row: OfferRow, changes: Partial<typeof recruitingOffer.$inferInsert>, action: string): Promise<OfferRow> {
  const [after] = await ctx.tx.update(recruitingOffer).set({ ...changes, version: row.version + 1 })
    .where(and(eq(recruitingOffer.organizationId, ctx.organization.id), eq(recruitingOffer.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: `recruiting.offer.${action}`, subject: subject(row.id),
    changes: [{ table: recruitingOffer, id: row.id, fields: [{ column: recruitingOffer.state, from: row.state, to: after!.state }, { column: recruitingOffer.revision, from: row.revision, to: after!.revision }] }] });
  return after!;
}

async function appendTerms(ctx: CommandContext, row: OfferRow, revision: number, terms: OfferTerms): Promise<void> {
  const [entry] = await ctx.tx.insert(recruitingOfferRevision).values({ organizationId: ctx.organization.id, offerId: row.id, revision, terms }).returning();
  await recordAuditEvent(ctx, { action: 'recruiting.offer.revision_recorded', subject: { ...subject(row.id), legalEntityId: terms.legalEntityId },
    changes: [{ table: recruitingOfferRevision, id: entry!.id, fields: [recruitingOfferRevision.revision, recruitingOfferRevision.terms] }] });
}

async function lockCandidacy(ctx: CommandContext, id: Id): Promise<CandidacyRow> {
  const [row] = await ctx.tx.select().from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, id))).for('update');
  if (!row) throw notFound();
  return row;
}

async function commandRecord(ctx: CommandContext, id: Id, options: { retry?: boolean; reserve?: boolean } = {}) {
  if (!ctx.can(MANAGE)) throw noPermission(MANAGE);
  const before = await findOffer(ctx, id);
  if (options.reserve) {
    const terms = await currentTerms(ctx, before);
    const [candidate] = await ctx.tx.select().from(recruitingCandidacy).where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, before.candidacyId)));
    if (!candidate) throw notFound();
    await authorize(ctx, { capability: MANAGE, subject: candidateSubject(candidate), classes: ['recruitment', 'candidate_pay'] });
    const opening = await findOpening(ctx, candidate.openingId);
    const req = await findRequisition(ctx, opening.requisitionId, { lock: true });
    checkBudget(terms, req);
  }
  await lockSlot(ctx, before.slotId);
  const row = await findOffer(ctx, id, true);
  const candidate = await managedCandidacy(ctx, row.candidacyId, { expectVersion: false });
  await authorize(ctx, { capability: MANAGE, subject: candidateSubject(candidate), classes: ['recruitment', 'candidate_pay'] });
  if (!options.retry) ctx.expectVersion(row.version);
  return { row, candidate };
}

const candidateSubject = (row: CandidacyRow) => ({ personId: row.personId, legalEntityId: row.legalEntityId, unitId: row.unitId });

export const draftOffer = defineCommand('recruiting.draftOffer', async (ctx, input: OfferInput & { candidacyId: Id; slotId: Id }): Promise<OfferResult> => {
  if (!ctx.can(MANAGE)) throw noPermission(MANAGE);
  const slot = await lockSlot(ctx, input.slotId);
  const candidate = await managedCandidacy(ctx, input.candidacyId, { expectVersion: false });
  await authorize(ctx, { capability: MANAGE, subject: candidateSubject(candidate), classes: ['recruitment', 'candidate_pay'] });
  const opening = await findOpening(ctx, candidate.openingId);
  if (candidate.state !== 'active' || opening.state !== 'open') throw refuse('domain_rule_violated', 'selection_not_open');
  if (slot.requisitionId !== opening.requisitionId || slot.state !== 'authorised') throw refuse('domain_rule_violated', 'slot_unavailable', ['slotId']);
  const stage = (await liveStages(ctx, [opening.id])).find(stage => stage.id === candidate.stageId);
  if (stage?.kind !== 'offer' || !(await advancedCandidacies(ctx, [candidate.id])).has(candidate.id)) throw refuse('domain_rule_violated', 'offer_needs_decision');
  const [existing] = await ctx.tx.select({ id: recruitingOffer.id }).from(recruitingOffer).where(and(eq(recruitingOffer.organizationId, ctx.organization.id), eq(recruitingOffer.candidacyId, candidate.id), inArray(recruitingOffer.state, OPEN_STATES)));
  if (existing) throw refuse('domain_rule_violated', 'offer_already_open');
  const terms = await shapeTerms(ctx, await findRequisition(ctx, slot.requisitionId), slot, input);
  const [row] = await ctx.tx.insert(recruitingOffer).values({ organizationId: ctx.organization.id, candidacyId: candidate.id, slotId: slot.id, state: 'draft', revision: 1 }).returning();
  await appendTerms(ctx, row!, 1, terms);
  await recordAuditEvent(ctx, { action: 'recruiting.offer.drafted', subject: { ...subject(row!.id), personId: candidate.personId, legalEntityId: candidate.legalEntityId },
    changes: [{ table: recruitingOffer, id: row!.id, fields: [recruitingOffer.state, recruitingOffer.revision] }] });
  return result(row!);
});

async function startApproval(ctx: CommandContext, row: OfferRow, candidate: CandidacyRow, terms: OfferTerms, revision: number): Promise<Id> {
  const approval = await openCase(ctx, { requestType: REQUEST, subject: { ...subject(row.id), personId: candidate.personId, legalEntityId: terms.legalEntityId },
    revision: String(revision), facts: { legal_entity: terms.legalEntityId, unit: terms.unitId, job: terms.jobId, relationship_kind: terms.kind, pay_position: rangePosition(terms), extras: terms.extras !== null } });
  if (approval.status === 'not_coverable') throw refuse('domain_rule_violated', 'approval_unavailable');
  return approval.caseId;
}

export const offerRequestType = defineRequestType({
  key: REQUEST, labelKey: 'huvela.recruiting.offers.request_type', subjectKind: offerKind,
  facts: { legal_entity: 'legal_entity', unit: 'unit', job: 'text', relationship_kind: 'code', pay_position: 'code', extras: 'boolean' },
  defaultRoute: {
    stages: [{ key: 'manager', label: 'huvela.recruiting.offers.manager', approvers: [{ kind: 'unit_head', unitFact: 'unit' }], quorum: { kind: 'any' } }],
    fallback: { kind: 'profile_holders', profile: LEAD },
  },
  link: () => PAGE,
  async onResolved(ctx, resolution) {
    if (resolution.state === 'cancelled') return;
    const row = await findOffer(ctx, resolution.subject.id, true);
    if (row.state !== 'pending_approval' || row.approvalCaseId !== resolution.caseId || String(row.revision) !== resolution.revision) return;
    const approved = resolution.state === 'approved';
    await auditedUpdate(ctx, row, { state: approved ? 'approved' : 'draft', authorisation: approved ? 'approval' : null }, resolution.state);
  },
});

export const submitOffer = defineCommand('recruiting.submitOffer', async (ctx, input: { id: Id }): Promise<OfferResult> => {
  const { row, candidate } = await commandRecord(ctx, input.id);
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'offer_not_draft');
  if ((await readApprovalSetting(ctx))?.approval === 'never') throw refuse('domain_rule_violated', 'approval_not_required');
  const approvalCaseId = await startApproval(ctx, row, candidate, await currentTerms(ctx, row), row.revision);
  return result(await auditedUpdate(ctx, row, { state: 'pending_approval', approvalCaseId }, 'submitted'));
});

export const authoriseOfferDirectly = defineCommand('recruiting.authoriseOfferDirectly', async (ctx, input: { id: Id }): Promise<OfferResult> => {
  const { row, candidate } = await commandRecord(ctx, input.id);
  await authorize(ctx, { capability: AUTHORIZE, subject: candidateSubject(candidate), classes: ['recruitment', 'candidate_pay'] });
  if ((await readApprovalSetting(ctx))?.approval !== 'never') throw refuse('domain_rule_violated', 'approval_required');
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'offer_not_draft');
  return result(await auditedUpdate(ctx, row, { state: 'approved', authorisation: 'direct' }, 'authorised_directly'));
});

export const reviseOffer = defineCommand('recruiting.reviseOffer', async (ctx, input: OfferInput & { id: Id }): Promise<OfferResult> => {
  const { row, candidate } = await commandRecord(ctx, input.id);
  if (!OPEN_STATES.some(state => state === row.state)) throw refuse('domain_rule_violated', 'offer_not_revisable');
  const before = await currentTerms(ctx, row);
  const slot = await lockSlot(ctx, row.slotId);
  const terms = await shapeTerms(ctx, await findRequisition(ctx, slot.requisitionId), slot, input);
  const revision = row.revision + 1;
  await appendTerms(ctx, row, revision, terms);
  const restart = needsApproval(before, terms);
  let { approvalCaseId, authorisation, state } = row;
  if (state === 'sent') {
    await releaseSlot(ctx, { slotId: row.slotId, offerId: row.id, reason: 'revised' });
    state = 'approved';
  }
  if (state === 'pending_approval' || (state === 'approved' && restart)) {
    if (state === 'pending_approval' && restart && approvalCaseId) await cancelCase(ctx, { caseId: approvalCaseId, reason: 'Offer terms revised' });
    if ((await readApprovalSetting(ctx))?.approval === 'never') {
      state = 'draft';
      approvalCaseId = null;
    }
    else {
      approvalCaseId = await startApproval(ctx, row, candidate, terms, revision);
      state = 'pending_approval';
    }
    authorisation = null;
  }
  return result(await auditedUpdate(ctx, row, { revision, state, approvalCaseId, authorisation, letterId: null, sentAt: null }, 'revised'));
});

export const sendOffer = defineCommand('recruiting.sendOffer', async (ctx, input: { id: Id }): Promise<OfferResult> => {
  const { row, candidate } = await commandRecord(ctx, input.id, { reserve: true });
  if (row.state !== 'approved') throw refuse('domain_rule_violated', 'offer_not_approved');
  const terms = await currentTerms(ctx, row);
  const opening = await findOpening(ctx, candidate.openingId);
  if (candidate.state !== 'active' || opening.state !== 'open') throw refuse('domain_rule_violated', 'selection_not_open');
  if (LocalDate.isBefore(terms.expiresOn, recruitingToday(ctx))) throw refuse('domain_rule_violated', 'offer_out_of_date');
  await reserveSlot(ctx, { requisitionId: opening.requisitionId, slotId: row.slotId, offerId: row.id });
  const letterId = await writeLetter(ctx, row.id, candidate.personId, opening.title, terms);
  await schedule(ctx, offerExpiry, { subject: subject(row.id), key: `${row.id}:${row.revision}`,
    due: { date: LocalDate.addDays(terms.expiresOn, 1), timeZone: TimeZone.utc }, payload: { id: row.id, revision: row.revision } });
  return result(await auditedUpdate(ctx, row, { state: 'sent', letterId, sentAt: ctx.clock.now() }, 'sent'));
});

async function publishOutcome(ctx: CommandContext, row: OfferRow, candidate: CandidacyRow, outcome: keyof typeof offerEvents): Promise<void> {
  if ((await findOpening(ctx, candidate.openingId)).confidential) return;
  await publish(ctx, offerEvents[outcome], { subject: subject(row.id), legalEntityId: candidate.legalEntityId,
    data: { offerId: row.id, candidacyId: candidate.id, openingId: candidate.openingId } });
}

export type OfferResponse = { id: Id; revision: number } & (
  { outcome: 'accepted'; means: 'signed_copy' | 'candidate_message'; evidence: { name: string; bytes: Uint8Array } }
  | { outcome: 'declined'; reason: string });

export const recordOfferResponse = defineCommand('recruiting.recordOfferResponse', async (ctx, input: OfferResponse): Promise<OfferResult> => {
  const { row, candidate } = await commandRecord(ctx, input.id, { retry: true });
  if (row.revision !== input.revision) throw refuse('domain_rule_violated', 'revision_not_current');
  if (row.state === 'accepted' && input.outcome === 'accepted') {
    ctx.expectVersion(row.version);
    await recordAuditEvent(ctx, { action: 'recruiting.offer.acceptance_replayed', subject: subject(row.id), changes: [] });
    return result(row);
  }
  ctx.expectVersion(row.version);
  if (row.state !== 'sent') throw refuse('domain_rule_violated', 'offer_not_sent');
  const terms = await currentTerms(ctx, row);
  if (LocalDate.isBefore(terms.expiresOn, recruitingToday(ctx))) throw refuse('domain_rule_violated', 'offer_out_of_date');
  if (input.outcome === 'declined') {
    const reason = requiredReason(input.reason);
    const close = (await closeReasons(ctx)).find(item => item.code === 'offer_declined' && item.active);
    if (!close) throw refuse('domain_rule_violated', 'decline_reason_unavailable');
    await releaseSlot(ctx, { slotId: row.slotId, offerId: row.id, reason: 'declined' });
    await writeClose(ctx, candidate, { reasonId: close.id, closedBy: 'candidate', note: reason }, 'withdrawn');
    await publishOutcome(ctx, row, candidate, 'declined');
    return result(await auditedUpdate(ctx, row, { state: 'declined', reason, initiator: 'candidate', responseAt: ctx.clock.now() }, 'declined'));
  }
  const opening = await findOpening(ctx, candidate.openingId);
  const req = await findRequisition(ctx, opening.requisitionId);
  const evidenceId = await storeEvidence(ctx, row.id, candidate.personId, terms, input.evidence);
  const target = await handover().start(ctx, {
    offerId: row.id, revision: row.revision, personId: candidate.personId, candidacyId: candidate.id, openingId: opening.id,
    requisitionId: req.id, slotId: row.slotId, terms, hiringManagerPersonId: req.hiringManagerPersonId, documentIds: row.letterId ? [row.letterId] : [],
  });
  await consumeSlot(ctx, { slotId: row.slotId, offerId: row.id });
  await recordOfferHire(ctx, candidate, target.relationshipId);
  await publishOutcome(ctx, row, candidate, 'accepted');
  return result(await auditedUpdate(ctx, row, { state: 'accepted', responseAt: ctx.clock.now(), responseMeans: `recorded_by_staff:${input.means}`,
    evidenceId, relationshipId: target.relationshipId, hiringCaseId: target.caseId }, 'accepted'));
});

export const withdrawOffer = defineCommand('recruiting.withdrawOffer', async (ctx, input: { id: Id; reason: string }): Promise<OfferResult> => {
  const { row } = await commandRecord(ctx, input.id);
  const reason = requiredReason(input.reason);
  if (!OPEN_STATES.some(state => state === row.state)) throw refuse('domain_rule_violated', 'offer_not_withdrawable');
  if (row.state === 'sent') await releaseSlot(ctx, { slotId: row.slotId, offerId: row.id, reason });
  if (row.state === 'pending_approval' && row.approvalCaseId) await cancelCase(ctx, { caseId: row.approvalCaseId, reason });
  return result(await auditedUpdate(ctx, row, { state: 'withdrawn', reason, initiator: 'organization' }, 'withdrawn'));
});

async function voidEffect(ctx: CommandContext, row: OfferRow, candidate: CandidacyRow, reason: string, initiator: 'organization' | 'candidate') {
  await releaseSlot(ctx, { slotId: row.slotId, offerId: row.id, reason });
  await undoOfferHire(ctx, candidate, reason);
  await publishOutcome(ctx, row, candidate, 'voided');
  return result(await auditedUpdate(ctx, row, { state: 'voided', reason, initiator }, 'voided'));
}

export const voidOffer = defineCommand('recruiting.voidOffer', async (ctx, input: { id: Id; reason: string; initiator: 'organization' | 'candidate' }): Promise<OfferResult> => {
  const { row, candidate } = await commandRecord(ctx, input.id);
  if (row.state !== 'accepted' || !row.relationshipId) throw refuse('domain_rule_violated', 'offer_not_accepted');
  const reason = requiredReason(input.reason);
  await handover().cancel(ctx, { offerId: row.id, caseId: row.hiringCaseId, relationshipId: row.relationshipId, reason });
  return voidEffect(ctx, row, candidate, reason, input.initiator);
});

export async function expireOffer(ctx: CommandContext, input: { id: Id; revision: number }): Promise<void> {
  const before = await findOffer(ctx, input.id);
  if (before.state !== 'sent' || before.revision !== input.revision) return;
  await lockSlot(ctx, before.slotId);
  const row = await findOffer(ctx, input.id, true);
  if (row.state !== 'sent' || row.revision !== input.revision) return;
  if (!LocalDate.isBefore((await currentTerms(ctx, row)).expiresOn, recruitingToday(ctx))) return;
  await releaseSlot(ctx, { slotId: row.slotId, offerId: row.id, reason: 'expired' });
  await auditedUpdate(ctx, row, { state: 'expired' }, 'expired');
  await publishOutcome(ctx, row, await lockCandidacy(ctx, row.candidacyId), 'expired');
}

export async function closeCancelledHire(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const rows = await ctx.tx.select().from(recruitingOffer).where(and(eq(recruitingOffer.organizationId, ctx.organization.id), eq(recruitingOffer.relationshipId, relationshipId), eq(recruitingOffer.state, 'accepted')));
  for (const before of rows) {
    await lockSlot(ctx, before.slotId);
    const row = await findOffer(ctx, before.id, true);
    if (row.state === 'accepted') await voidEffect(ctx, row, await lockCandidacy(ctx, row.candidacyId), 'Pre-hire cancelled', 'organization');
  }
}
