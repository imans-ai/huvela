import { and, eq, getTableColumns, gt, lte } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { generateDocumentFor, getDocument } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate, today } from '../../../kernel/time';
import { getLegalEntity } from '../../../kernel/structure';
import { endingStates } from '../../people';
import { lastChange } from '../enrolments/enrolments';
import { benefitsEnrolment as e } from '../enrolments/schema';
import { contributionType } from '../entitlements/contributions';
import { benefitsContributionSnapshot as s } from '../entitlements/schema';
import { benefitsPlan as p } from '../plans/schema';
import { benefitsRegulation } from '../plans/ports';
import { MANAGE, SELF, VIEW, continuationKind, refuse } from '../shared';
import { benefitsContinuationOffer as c } from './schema';

type Offer = typeof c.$inferSelect;
const auditSubject = (row: Offer) => ({ kind: continuationKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId });
const match = (ctx: CommandContext, id: Id) => and(eq(c.organizationId, ctx.organization.id), eq(c.id, id));
export const continuationDeadline = defineWorkKind('benefits.continuationDeadline', z.object({ offerId: Id.schema, optionUntil: LocalDate.schema }));

export async function onContinuationDeadline(ctx: CommandContext, work: DueWork<{ offerId: Id; optionUntil: LocalDate }>): Promise<void> {
  const { offerId, optionUntil } = work.payload;
  const [row] = await ctx.tx.select().from(c).where(match(ctx, offerId)).for('update');
  if (!row || row.state !== 'offered' || row.optionUntil !== optionUntil) return;
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  if (today(ctx.clock, entity.timeZone) <= optionUntil) return;
  await ctx.tx.update(c).set({ state: 'expired', version: row.version + 1 }).where(match(ctx, offerId));
  await recordAuditEvent(ctx, { action: 'benefits.continuation.expired', subject: auditSubject(row), changes: [{ table: c, id: row.id, fields: [c.state] }] });
}

/** Wake-up from an applied termination. Contribution history and modality are not present on the event. */
export async function onTermination(ctx: CommandContext, input: Pick<Offer, 'movementId' | 'personId' | 'legalEntityId' | 'relationshipId' | 'endedOn'>): Promise<void> {
  const org = ctx.organization.id;
  const enrolments = await ctx.tx.select({ id: e.id }).from(e).innerJoin(p, and(eq(p.organizationId, e.organizationId), eq(p.id, e.planId)))
    .where(and(eq(e.organizationId, org), eq(e.relationshipId, input.relationshipId), eq(e.personId, input.personId), eq(e.legalEntityId, input.legalEntityId),
      eq(e.requestState, 'approved'), eq(p.kind, 'health'), eq(p.regulatoryProfile, 'health_continuation'), lte(e.from, input.endedOn)));
  for (const enrolment of enrolments) {
    const change = await lastChange(ctx, enrolment.id, input.endedOn);
    if (change?.participation === 'ended') continue;
    const [created] = await ctx.tx.insert(c).values({ organizationId: org, ...input, enrolmentId: enrolment.id, state: 'needs_review' }).onConflictDoNothing().returning();
    if (!created) continue;
    await recordAuditEvent(ctx, { action: 'benefits.continuation.opened', subject: auditSubject(created), changes: [{ table: c, id: created.id, fields: [c.state, c.movementId] }] });
  }
}

async function lockOffer(ctx: CommandContext, id: Id, self: boolean) {
  const [row] = await ctx.tx.select().from(c).where(match(ctx, id)).for('update');
  if (!row) throw refuse('not_found', 'continuation_not_found');
  await authorize(ctx, { capability: self ? SELF : MANAGE, selfOnly: self, classes: ['payroll_financial'],
    subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId } });
  ctx.expectVersion(row.version);
  return row;
}

export const continuationReviewInput = z.strictObject({
  modality: z.enum(['dismissed_without_cause', 'retirement', 'other', 'unknown']),
  contribution: z.enum(['premium', 'employer_paid', 'copayment_only', 'unknown']),
  months: z.number().int().min(0).max(1200),
  externalPremiums: z.array(z.strictObject({ month: LocalDate.schema, documentId: Id.schema })).max(1200).optional(),
});
const reviewInput = continuationReviewInput;

type PaymentVerification = (ctx: OperationContext, input: { relationshipId: Id; legalEntityId: Id; source: string; factType: string; sourceRef: Id;
  setIds: readonly Id[]; }) => Promise<ReadonlySet<Id>>;
let verifyPayments: PaymentVerification | undefined;

export function registerContributionPaymentVerification(verify: PaymentVerification): void {
  verifyPayments = verify;
}

async function contributionHistory(ctx: OperationContext, row: Offer) {
  const months = await ctx.tx.select({ from: s.periodFrom, inputSetId: s.inputSetId }).from(s)
    .where(and(eq(s.organizationId, ctx.organization.id), eq(s.enrolmentId, row.enrolmentId), lte(s.periodTo, row.endedOn)));
  const verified = await verifyPayments?.(ctx, { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, source: 'benefits', factType: contributionType,
    sourceRef: row.enrolmentId, setIds: months.map(month => month.inputSetId) });
  const verifiedMonths = new Set(months.filter(month => verified?.has(month.inputSetId)).map(month => month.from));
  // Frozen sets are evidence of instructions, and can be superseded. Count only paid results.
  return { verifiedMonths, unverifiedMonths: new Set(months.filter(month => !verifiedMonths.has(month.from)).map(month => month.from)) };
}

export const continuationPaymentHistory = defineQuery('benefits.continuationPaymentHistory', async (ctx, input: { offerId: Id }) => {
  const [row] = await ctx.tx.select().from(c).where(and(eq(c.organizationId, ctx.organization.id), eq(c.id, input.offerId)));
  if (!row) throw refuse('not_found', 'continuation_not_found');
  await authorize(ctx, { capability: VIEW, classes: ['payroll_financial'], subject: {
    personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
  } });
  const [visible] = await readWithAccess(ctx, { capability: VIEW, subjectKind: continuationKind, tables: [c],
    subject: { person: c.personId, relationship: c.relationshipId, legalEntity: c.legalEntityId },
    fields: { enrolmentId: ['payroll_financial'] },
    query: ({ where, select }) => ctx.tx.select({ id: c.id, enrolmentId: c.enrolmentId, ...select }).from(c)
      .where(and(eq(c.organizationId, ctx.organization.id), eq(c.id, input.offerId), where)) });
  if (!visible?.enrolmentId) throw refuse('no_access', 'continuation_not_found');
  const history = await contributionHistory(ctx, row);
  const external = new Set(row.externalPremiums?.map(item => item.month));
  return { verifiedMonths: history.verifiedMonths.size, unverifiedMonths: [...history.unverifiedMonths].filter(month => !external.has(month)).length,
    ...(external.size ? { externalVerifiedMonths: [...external].filter(month => !history.verifiedMonths.has(month)).length } : {}) };
});

async function reviewedFacts(ctx: CommandContext, row: Offer, reviewed?: z.infer<typeof reviewInput>) {
  const movement = (await endingStates(ctx, { movementIds: [row.movementId] })).get(row.movementId);
  if (movement && (movement.state !== 'applied' || movement.effectiveDate !== row.endedOn)) throw refuse('domain_rule_violated', 'continuation_needs_review');
  const modality = movement?.modality === 'dismissal' ? 'dismissed_without_cause' : movement?.modality ? 'other' : reviewed?.modality ?? 'unknown';
  const history = await contributionHistory(ctx, row);
  // Payroll corroborates a minimum. It cannot establish the worker's full pre-Huvela/provider history.
  if (history.verifiedMonths.size > 0 && (!reviewed || reviewed.months < history.verifiedMonths.size || reviewed.contribution !== 'premium')) {
    throw refuse('domain_rule_violated', 'continuation_needs_review');
  }
  const externalPremiums = [];
  if (reviewed?.externalPremiums) {
    const combined = new Set(history.verifiedMonths);
    const documents = new Map<Id, Awaited<ReturnType<typeof getDocument>>>();
    for (const { month, documentId } of reviewed.externalPremiums) {
      if (month !== LocalDate.startOfMonth(month) || month > row.endedOn || combined.has(month)) throw refuse('invalid_input', 'invalid_continuation_decision');
      const document = documents.get(documentId) ?? await getDocument(ctx, { id: documentId });
      documents.set(documentId, document);
      if (!document.current || document.state !== 'issued' || document.dataClass !== 'payroll_financial' || document.personId !== row.personId
        || document.relationshipId !== row.relationshipId || document.legalEntityId !== row.legalEntityId) {
        throw refuse('invalid_input', 'invalid_continuation_decision');
      }
      combined.add(month);
      externalPremiums.push({ month, documentId, versionId: document.current.id });
    }
    if (reviewed.contribution !== 'premium' || reviewed.months !== combined.size
      || [...history.unverifiedMonths].some(month => !combined.has(month))) throw refuse('domain_rule_violated', 'continuation_needs_review');
  }
  return { modality, contribution: reviewed?.contribution ?? 'unknown', months: reviewed?.months ?? history.verifiedMonths.size, externalPremiums } as const;
}

export const generateContinuationLetter = defineCommand('benefits.generateContinuationLetter', async (ctx, input: {
  offerId: Id; templateId: Id; review: z.input<typeof reviewInput>;
}) => {
  const row = await lockOffer(ctx, input.offerId, false);
  if (row.state !== 'needs_review') throw refuse('domain_rule_violated', 'continuation_already_reviewed');
  const review = reviewInput.safeParse(input.review);
  if (!review.success) throw refuse('invalid_input', 'invalid_continuation_decision');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const facts = await reviewedFacts(ctx, row, review.data);
  const decision = portFor(entity, benefitsRegulation, row.endedOn).continuation?.(facts);
  if (decision?.state !== 'eligible') throw refuse('domain_rule_violated', 'continuation_needs_review');
  const letter = await generateDocumentFor(ctx, { templateId: input.templateId, personId: row.personId, relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId, subject: { kind: continuationKind, id: row.id } }, { values: ({ type, dataClass }) => {
    if (type !== 'other' || dataClass !== 'payroll_financial') throw refuse('invalid_input', 'continuation_letter_mismatch');
    return {};
  } });
  await recordAuditEvent(ctx, { action: 'benefits.continuation.letter_generated', subject: auditSubject(row) });
  return letter;
});

export const openContinuation = defineCommand('benefits.openContinuation', async (ctx, input: {
  offerId: Id; outcome: 'offered' | 'not_applicable'; reason: string; letterId?: Id; deliveredOn?: LocalDate;
  deliveryReference?: string; review?: z.input<typeof reviewInput>;
}) => {
  const row = await lockOffer(ctx, input.offerId, false);
  if (row.state !== 'needs_review') throw refuse('domain_rule_violated', 'continuation_already_reviewed');
  const reason = input.reason.trim();
  if (!reason || reason.length > 1000 || !['offered', 'not_applicable'].includes(input.outcome)) throw refuse('invalid_input', 'invalid_continuation_decision');
  const deliveredOn = input.deliveredOn ? LocalDate.parse(input.deliveredOn) : null;
  const review = input.review === undefined ? null : reviewInput.safeParse(input.review);
  if (review && !review.success) throw refuse('invalid_input', 'invalid_continuation_decision');
  const deliveryReference = input.deliveryReference?.trim() || null;
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const facts = await reviewedFacts(ctx, row, review?.data);
  const decision = portFor(entity, benefitsRegulation, row.endedOn).continuation?.(facts);
  let coverageUntil: LocalDate | null = null;
  if (input.outcome === 'offered') {
    if (decision?.state !== 'eligible') throw refuse('domain_rule_violated', 'continuation_needs_review');
    if (!input.letterId || !deliveredOn || !deliveryReference || deliveryReference.length > 160) throw refuse('invalid_input', 'continuation_delivery_required');
    coverageUntil = LocalDate.addMonths(row.endedOn, decision.months);
    if (deliveredOn < row.endedOn || deliveredOn > today(ctx.clock, entity.timeZone)) throw refuse('invalid_input', 'invalid_continuation_delivery_date');
    const letter = await getDocument(ctx, { id: input.letterId });
    if (!letter.current || letter.personId !== row.personId || letter.relationshipId !== row.relationshipId) throw refuse('invalid_input', 'continuation_letter_mismatch');
    const optionUntil = LocalDate.addDays(deliveredOn, 30);
    await schedule(ctx, continuationDeadline, { subject: { kind: continuationKind, id: row.id }, key: row.id,
      due: { date: LocalDate.addDays(optionUntil, 1), timeZone: entity.timeZone }, payload: { offerId: row.id, optionUntil } });
  }
  else if (input.letterId || deliveredOn || deliveryReference) {
    throw refuse('invalid_input', 'unexpected_continuation_delivery');
  }
  else if (review && decision?.state !== 'not_applicable') throw refuse('domain_rule_violated', 'continuation_needs_review');
  const [saved] = await ctx.tx.update(c).set({ state: input.outcome, reason, letterId: input.letterId ?? null, deliveredOn,
    contributionMonths: review ? facts.months : null, contribution: review ? facts.contribution : null, modality: facts.modality,
    coverageUntil, deliveryReference, externalPremiums: facts.externalPremiums.length ? facts.externalPremiums : null,
    optionUntil: deliveredOn ? LocalDate.addDays(deliveredOn, 30) : null, version: row.version + 1 }).where(match(ctx, row.id)).returning();
  await recordAuditEvent(ctx, { action: 'benefits.continuation.reviewed', subject: auditSubject(row), changes: [{ table: c, id: row.id,
    fields: [c.state, c.reason, c.deliveredOn, c.contributionMonths, c.contribution, c.modality, c.coverageUntil, c.deliveryReference, c.externalPremiums] }] });
  return saved!;
});

export const recordContinuationAnswer = defineCommand('benefits.recordContinuationAnswer', async (ctx, input: { offerId: Id; answer: 'accepted' | 'declined' }) => {
  const row = await lockOffer(ctx, input.offerId, true);
  if (!['accepted', 'declined'].includes(input.answer)) throw refuse('invalid_input', 'invalid_continuation_answer');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const date = today(ctx.clock, entity.timeZone);
  if (row.state !== 'offered' || !row.deliveredOn || !row.optionUntil || date < row.deliveredOn || date > row.optionUntil) {
    throw refuse('domain_rule_violated', 'continuation_option_closed');
  }
  const [saved] = await ctx.tx.update(c).set({ state: input.answer, answeredOn: date, version: row.version + 1 }).where(match(ctx, row.id)).returning();
  await cancel(ctx, continuationDeadline, { key: row.id });
  await recordAuditEvent(ctx, { action: 'benefits.continuation.answered', subject: auditSubject(row), changes: [{ table: c, id: row.id, fields: [c.state, c.answeredOn] }] });
  return saved!;
});

export const continuationOffers = defineQuery('benefits.continuationOffers', async (ctx, input: { relationshipId?: Id; self?: boolean; after?: Id; pending?: boolean }) =>
  readWithAccess(ctx, { capability: input.self ? SELF : VIEW, selfOnly: input.self ?? false, subjectKind: continuationKind, tables: c,
    subject: { person: c.personId, relationship: c.relationshipId, legalEntity: c.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(c), ...select }).from(c).where(and(eq(c.organizationId, ctx.organization.id),
      input.relationshipId ? eq(c.relationshipId, input.relationshipId) : undefined, input.pending ? eq(c.state, 'needs_review') : undefined,
      input.after ? gt(c.id, input.after) : undefined, where)).orderBy(c.id).limit(100) }));

export const continuationWorklist = defineQuery('benefits.continuationWorklist', async (ctx, input: { after?: Id }) => {
  const rows = (await continuationOffers(ctx, { ...input, pending: true })).filter(row => row.state === 'needs_review');
  const personIds = rows.flatMap(row => row.personId ? [row.personId] : []);
  const names = personIds.length ? await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' }) : new Map<Id, string>();
  return rows.map(row => ({
    id: row.id, version: row.version, endedOn: row.endedOn,
    personName: row.personId ? names.get(row.personId) ?? null : null,
  }));
});
