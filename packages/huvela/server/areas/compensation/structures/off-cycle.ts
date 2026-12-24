/**
 * The Off-cycle Pay Change: a `pay_change` a compensation holder proposes outside a Compensation
 * Review, on its own route.
 *
 * - `proposeOffCycleChange`: a draft with the new base pay (absolute), an optional Pay Placement,
 *   the date, the reason and a justification, reviewed against the range on every revision.
 *   Starting one needs a Grant covering `compensation` and `compensation_planning` on the person
 *   under `huvela.pay_reviews.manage` ("a Grant covering compensation on the person").
 * - `submitOffCycleChange`: reviewed again on the facts as they are, then one Approval Case of the
 *   Request Type `compensation.off_cycle_pay_change` with the review's exported facts. Its default
 *   route is the compensation specialist, plus the budget authority (the administrator by default)
 *   when the change is an exception: above the maximum, below the minimum, or an increase above
 *   `compensation.exception_increase_threshold`.
 * - On approval, in the deciding transaction: the Movement is created `authorized` under the
 *   authority kind `compensation.off_cycle_change` (ADR 0175) and released at once
 *   (`applyAuthorized`), so it is validated, its Documents and Acceptances asked and its facts
 *   written like any approved Movement. A rejection closes the change, a return reopens the draft.
 * - `withdrawOffCycleChange`: a draft or a pending change, with a reason; a pending case is cancelled.
 * - Reads `offCycleChange` and `offCycleChanges`, through the access kernel: until it is decided the
 *   proposal is `compensation_planning` (ADR 0061), so nobody reads their own.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type Resolution, cancelCase, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { type AuthorizedPayload, applyAuthorized, authorityPayloadHash, authorizeMovement } from '../../people';
import { shapePlacement } from './domain/placement';
import { readCompensationSettings } from './defaults-settings';
import { notFound, offCycleChangeKind, optionalText, refuse } from './kinds';
import { PAY_PLACEMENT_GROUP } from './placement';
import { BASE_PAY, type PayProposalReview, reviewPayProposal } from './review';
import { type OffCycleProposal, type OffCycleReview, type OffCycleState, compensationOffCycleChange } from './schema';

export const OFF_CYCLE_REQUEST = 'compensation.off_cycle_pay_change';
export const OFF_CYCLE_AUTHORITY = 'compensation.off_cycle_change';
/** The reference profile whose holders decide the specialist stage (`defaults.ts`). */
export const SPECIALIST_PROFILE = 'compensation.compensation_specialist';
/** Who proposes and who reads the changes: a compensation holder on the person (the page's Permission). */
const PROPOSE = 'huvela.pay_reviews.manage';
const LONGEST_JUSTIFICATION = 2000;

async function requireManagerStartEnabled(ctx: OperationContext, relationshipId: Id, legalEntityId: Id) {
  const actor = await linkedPersonOf(ctx);
  if (!actor) return;
  const { substantiveRelationshipId } = await people(ctx).managerOf(ctx, { relationshipId, on: today(ctx.clock, TimeZone.utc) });
  if (!substantiveRelationshipId) return;
  const manager = await people(ctx).employment(ctx, { relationshipId: substantiveRelationshipId });
  if (manager?.personId === actor && !(await readCompensationSettings(ctx)).managerEntities.includes(legalEntityId)) {
    throw new HuvelaError('no_access', { i18nKey: 'huvela.compensation.settings.managerDisabled' });
  }
}

type Row = typeof compensationOffCycleChange.$inferSelect;

const auditSubject = (row: Pick<Row, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: offCycleChangeKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

const caseSubject = (row: Row) => ({ kind: offCycleChangeKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? 'system');

/** The facts the route's conditions read. */
const FACTS = {
  legal_entity: 'legal_entity',
  effective_date: 'date',
  increase_percent: 'number',
  new_range_position: 'number',
  above_max: 'boolean',
  below_min: 'boolean',
  off_cycle: 'boolean',
  budget_exceeded: 'boolean',
  in_open_review: 'boolean',
  promotion: 'boolean',
  exception: 'boolean',
} as const;

async function findRow(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<Row> {
  const query = ctx.tx.select().from(compensationOffCycleChange)
    .where(and(eq(compensationOffCycleChange.organizationId, ctx.organization.id), eq(compensationOffCycleChange.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('off_cycle_change');
  return row;
}

async function update(ctx: CommandContext, row: Row, values: Partial<Omit<Row, 'id' | 'organizationId' | 'createdAt' | 'version'>>): Promise<Row> {
  const [updated] = await ctx.tx.update(compensationOffCycleChange)
    .set({ ...values, version: row.version + 1 })
    .where(and(eq(compensationOffCycleChange.organizationId, ctx.organization.id), eq(compensationOffCycleChange.id, row.id)))
    .returning();
  return updated!;
}

/** The authority's payload: exactly the Movement the change becomes. */
export function payloadOf(row: Pick<Row, 'relationshipId' | 'effectiveDate' | 'reasonCode' | 'proposal'>): AuthorizedPayload {
  return {
    relationshipId: row.relationshipId,
    type: 'pay_change',
    effectiveDate: row.effectiveDate,
    reasonCode: row.reasonCode,
    changes: {
      [BASE_PAY]: row.proposal.basePay,
      ...(row.proposal.payPlacement ? { [PAY_PLACEMENT_GROUP]: row.proposal.payPlacement } : {}),
    },
  };
}

function snapshotOf(review: PayProposalReview): OffCycleReview {
  return {
    warnings: review.warnings.map(warning => ({ code: warning.code, params: warning.params })),
    facts: { ...review.facts },
    pins: review.pins.map(pin => ({ ...pin })),
  };
}

async function reviewOf(ctx: OperationContext, row: Pick<Row, 'relationshipId' | 'legalEntityId' | 'effectiveDate' | 'reasonCode' | 'proposal'>): Promise<PayProposalReview> {
  return reviewPayProposal(ctx, {
    subject: { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    type: 'pay_change',
    effectiveDate: row.effectiveDate,
    reasonCode: row.reasonCode,
    changes: payloadOf(row).changes,
    offCycle: true,
  });
}

/** The proposal as given, shaped: base pay is the `pay` area's value (checked when the Movement is made), the placement is shaped here. */
function shapeProposal(input: { basePay: Readonly<Record<string, unknown>>; payPlacement?: unknown }): OffCycleProposal {
  const amount = input.basePay.amount;
  if (typeof amount !== 'string' || !/^\d+(\.\d+)?$/.test(amount.trim())) throw refuse('invalid_input', 'amount_required', ['basePay', 'amount']);
  const basePay = { ...input.basePay, amount: amount.trim() };
  if (input.payPlacement === undefined || input.payPlacement === null) return { basePay, payPlacement: null };
  const shaped = shapePlacement(input.payPlacement);
  const first = shaped.issues[0];
  if (first) throw refuse('invalid_input', first.rule, ['payPlacement', ...first.field]);
  return { basePay, payPlacement: shaped.value };
}

export interface OffCycleChangeView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly name: string;
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string | null;
  readonly state: OffCycleState;
  /** Absent when the viewer's rule does not carry `compensation_planning`. */
  readonly proposal?: OffCycleProposal;
  readonly justification?: string;
  readonly review?: OffCycleReview | null;
  readonly approvalCaseId: Id | null;
  readonly movementId: Id | null;
  readonly version: number;
  readonly hidden: readonly string[];
}

export interface ProposeOffCycleInput {
  /** The draft to revise (send its version); absent for a new one. */
  readonly id?: Id | null;
  readonly newId?: Id;
  readonly relationshipId: Id;
  readonly effectiveDate: LocalDate;
  readonly reasonCode?: string | null;
  /** The new base pay, absolute, in the `pay` area's shape: `{ amount, payUnit, … }`. */
  readonly basePay: Readonly<Record<string, unknown>>;
  /** The Pay Placement to set, or none to leave it. */
  readonly payPlacement?: { readonly stepCode?: string | null; readonly gradeOverride?: { readonly gradeId: string; readonly reason: string } | null } | null;
  readonly justification: string;
}

/** Creates or revises an Off-cycle Pay Change draft, reviewed against the range; returns it with the review. */
export const proposeOffCycleChange = defineCommand('compensation.proposeOffCycleChange', async (ctx, input: ProposeOffCycleInput): Promise<OffCycleChangeView> => {
  const existing = input.id ? await findRow(ctx, input.id, { lock: true }) : null;
  if (existing) {
    ctx.expectVersion(existing.version);
    if (existing.state !== 'draft') throw refuse('domain_rule_violated', 'off_cycle_not_draft', null, { state: existing.state });
    if (existing.relationshipId !== input.relationshipId) throw refuse('invalid_input', 'off_cycle_other_relationship', ['relationshipId']);
  }
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('relationship');
  await authorize(ctx, {
    capability: PROPOSE,
    subject: { personId: employment.personId, relationshipId: employment.relationshipId, legalEntityId: employment.legalEntityId },
    classes: ['compensation', 'compensation_planning'],
  });
  await requireManagerStartEnabled(ctx, employment.relationshipId, employment.legalEntityId);
  const justification = optionalText(input.justification);
  if (justification === null) throw refuse('invalid_input', 'justification_required', ['justification']);
  if (justification.length > LONGEST_JUSTIFICATION) throw refuse('invalid_input', 'justification_long', ['justification']);
  const effectiveDate = LocalDate.parse(input.effectiveDate);
  const values = {
    relationshipId: employment.relationshipId,
    personId: employment.personId,
    legalEntityId: employment.legalEntityId,
    effectiveDate,
    reasonCode: optionalText(input.reasonCode),
    proposal: shapeProposal(input),
    justification,
  };
  const review = snapshotOf(await reviewOf(ctx, values));
  let row: Row;
  if (existing) {
    row = await update(ctx, existing, { ...values, review });
    await recordAuditEvent(ctx, {
      action: 'compensation.off_cycle_change.revised',
      subject: auditSubject(row),
      changes: [{ table: compensationOffCycleChange, id: row.id, fields: [compensationOffCycleChange.effectiveDate, compensationOffCycleChange.reasonCode, compensationOffCycleChange.proposal, compensationOffCycleChange.justification] }],
    });
  }
  else {
    const [created] = await ctx.tx.insert(compensationOffCycleChange).values({
      ...(input.newId ? { id: input.newId } : {}),
      organizationId: ctx.organization.id,
      ...values,
      review,
      state: 'draft',
      proposedBy: actorOf(ctx),
    }).returning();
    row = created!;
    await recordAuditEvent(ctx, {
      action: 'compensation.off_cycle_change.proposed',
      subject: auditSubject(row),
      changes: [{ table: compensationOffCycleChange, id: row.id, fields: [compensationOffCycleChange.relationshipId, compensationOffCycleChange.effectiveDate, compensationOffCycleChange.proposal, compensationOffCycleChange.justification] }],
    });
  }
  return oneView(ctx, row.id);
});

/** Sends a draft to its route: reviewed again on today's facts, then one Approval Case with the review's facts. Send its version. */
export const submitOffCycleChange = defineCommand('compensation.submitOffCycleChange', async (ctx, input: { id: Id }): Promise<OffCycleChangeView> => {
  const row = await findRow(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'draft') throw refuse('domain_rule_violated', 'off_cycle_not_draft', null, { state: row.state });
  await authorize(ctx, { capability: PROPOSE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['compensation', 'compensation_planning'] });
  await requireManagerStartEnabled(ctx, row.relationshipId, row.legalEntityId);
  const review = await reviewOf(ctx, row);
  const facts = { ...review.facts, legal_entity: row.legalEntityId, effective_date: row.effectiveDate };
  const opened = await openCase(ctx, { requestType: OFF_CYCLE_REQUEST, subject: caseSubject(row), revision: `${row.id}:${row.version}`, facts });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'off_cycle_not_coverable', null);
  const updated = await update(ctx, row, { state: 'pending', approvalCaseId: opened.caseId, review: snapshotOf(review), submittedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'compensation.off_cycle_change.submitted',
    subject: auditSubject(row),
    changes: [{ table: compensationOffCycleChange, id: row.id, fields: [{ column: compensationOffCycleChange.state, from: row.state, to: 'pending' }, compensationOffCycleChange.approvalCaseId] }],
  });
  return oneView(ctx, updated.id);
});

/** Withdraws a draft or a pending change, with a reason; a pending case is cancelled. Send its version. */
export const withdrawOffCycleChange = defineCommand('compensation.withdrawOffCycleChange', async (ctx, input: { id: Id; reason: string }): Promise<OffCycleChangeView> => {
  const reason = optionalText(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findRow(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'draft' && row.state !== 'pending') throw refuse('domain_rule_violated', 'off_cycle_closed', null, { state: row.state });
  await authorize(ctx, { capability: PROPOSE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['compensation', 'compensation_planning'] });
  const updated = await update(ctx, row, { state: 'withdrawn', decidedAt: ctx.clock.now() });
  if (row.state === 'pending' && row.approvalCaseId) await cancelCase(ctx, { caseId: row.approvalCaseId, reason });
  await recordAuditEvent(ctx, {
    action: 'compensation.off_cycle_change.withdrawn',
    subject: auditSubject(row),
    reason,
    changes: [{ table: compensationOffCycleChange, id: row.id, fields: [{ column: compensationOffCycleChange.state, from: row.state, to: 'withdrawn' }] }],
  });
  return oneView(ctx, updated.id);
});

/**
 * The effect of the decided case, in the deciding transaction. Approved: the Movement is created
 * under this change's authority and released at once. Rejected: closed. Returned: a draft again.
 * Withdrawn, expired or cancelled: withdrawn. A change already closed is left alone.
 */
export async function onOffCycleResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await findRow(ctx, resolution.subject.id, { lock: true });
  if (row.state !== 'pending' || row.approvalCaseId !== resolution.caseId) return;
  const next: OffCycleState = resolution.state === 'approved' ? 'approved' : resolution.state === 'rejected' ? 'rejected' : resolution.state === 'returned' ? 'draft' : 'withdrawn';
  let updated = await update(ctx, row, { state: next, decidedAt: next === 'draft' ? null : ctx.clock.now() });
  if (next === 'approved') {
    const authorized = await authorizeMovement(ctx, {
      payload: payloadOf(updated),
      authority: { kind: OFF_CYCLE_AUTHORITY, ref: updated.id },
      origin: { area: 'compensation', ref: updated.id },
    });
    await applyAuthorized(ctx, { movementId: authorized.movementId });
    updated = await update(ctx, updated, { movementId: authorized.movementId });
  }
  await recordAuditEvent(ctx, {
    action: `compensation.off_cycle_change.${next === 'draft' ? 'returned' : next}`,
    subject: auditSubject(row),
    changes: [{ table: compensationOffCycleChange, id: row.id, fields: [{ column: compensationOffCycleChange.state, from: row.state, to: next }, ...(next === 'approved' ? [compensationOffCycleChange.movementId] : [])] }],
  });
}

/** The Request Type of the off-cycle route. */
export const offCycleRequestType = defineRequestType({
  key: OFF_CYCLE_REQUEST,
  labelKey: 'huvela.compensation.structures.off_cycle.request_type',
  subjectKind: offCycleChangeKind,
  facts: FACTS,
  soleAuthority: false,
  defaultRoute: {
    stages: [
      {
        key: 'specialist',
        label: 'huvela.compensation.structures.off_cycle.stages.specialist',
        approvers: [{ kind: 'profile_holders', profile: SPECIALIST_PROFILE, dataClass: 'compensation' }],
        quorum: { kind: 'any' },
        due: { amount: 5, unit: 'business_days' },
        reminders: [3],
      },
      {
        key: 'budget_authority',
        label: 'huvela.compensation.structures.off_cycle.stages.budget_authority',
        approvers: [{ kind: 'profile_holders', profile: 'administrator', dataClass: 'compensation' }],
        quorum: { kind: 'any' },
        conditions: [{ fact: 'exception', operator: 'eq', value: true }],
        due: { amount: 5, unit: 'business_days' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
    expiry: { amount: 60, unit: 'calendar_days' },
  },
  link: subject => `/huvela/compensation/pay-changes?change=${subject.id}`,
  onResolved: onOffCycleResolved,
});

/**
 * The authority kind `compensation.off_cycle_change` (ADR 0175): an approved Off-cycle Pay Change
 * authorises exactly its `pay_change`, at the revision its case decided.
 */
export const offCycleAuthority = {
  kind: OFF_CYCLE_AUTHORITY,
  validForDays: 30,
  async verify(ctx: OperationContext, input: { readonly ref: string }) {
    const parsed = Id.schema.safeParse(input.ref);
    if (!parsed.success) return null;
    const [row] = await ctx.tx.select().from(compensationOffCycleChange)
      .where(and(eq(compensationOffCycleChange.organizationId, ctx.organization.id), eq(compensationOffCycleChange.id, parsed.data)))
      .limit(1);
    if (!row) return null;
    return {
      resolved: row.state === 'approved',
      revision: `${row.id}@${row.approvalCaseId ?? ''}`,
      relationshipId: row.relationshipId,
      types: ['pay_change' as const],
      payloadHash: authorityPayloadHash(payloadOf(row)),
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Reads

function viewOfRow(row: Partial<Row> & Pick<Row, 'id'>, name: string, hidden: readonly string[]): OffCycleChangeView {
  return {
    id: row.id,
    relationshipId: row.relationshipId!,
    personId: row.personId!,
    legalEntityId: row.legalEntityId!,
    name,
    effectiveDate: row.effectiveDate!,
    reasonCode: row.reasonCode ?? null,
    state: row.state!,
    ...(row.proposal ? { proposal: row.proposal } : {}),
    ...(row.justification === undefined ? {} : { justification: row.justification }),
    ...(row.review === undefined ? {} : { review: row.review }),
    approvalCaseId: row.approvalCaseId ?? null,
    movementId: row.movementId ?? null,
    version: row.version!,
    hidden,
  };
}

const subject = { person: compensationOffCycleChange.personId, relationship: compensationOffCycleChange.relationshipId, legalEntity: compensationOffCycleChange.legalEntityId };

async function readRows(ctx: OperationContext, where: { ids?: readonly Id[]; states?: readonly OffCycleState[] }) {
  return readWithAccess<Row>(ctx, {
    capability: PROPOSE,
    subjectKind: offCycleChangeKind,
    subject,
    tables: [compensationOffCycleChange],
    ...(where.states ? { describe: { states: [...where.states] } } : {}),
    query: ({ where: reached, select }) => ctx.tx.select({ ...compensationOffCycleChangeColumns(), ...select })
      .from(compensationOffCycleChange)
      .where(and(
        eq(compensationOffCycleChange.organizationId, ctx.organization.id),
        where.ids ? inArray(compensationOffCycleChange.id, [...where.ids]) : undefined,
        where.states ? inArray(compensationOffCycleChange.state, [...where.states]) : undefined,
        reached,
      ))
      .orderBy(desc(compensationOffCycleChange.createdAt)) as unknown as Promise<readonly Row[]>,
  });
}

function compensationOffCycleChangeColumns() {
  const table = compensationOffCycleChange;
  return {
    id: table.id,
    relationshipId: table.relationshipId,
    personId: table.personId,
    legalEntityId: table.legalEntityId,
    effectiveDate: table.effectiveDate,
    reasonCode: table.reasonCode,
    proposal: table.proposal,
    justification: table.justification,
    review: table.review,
    state: table.state,
    approvalCaseId: table.approvalCaseId,
    movementId: table.movementId,
    version: table.version,
  };
}

async function viewsOf(ctx: OperationContext, ids: readonly Id[] | null, states?: readonly OffCycleState[]): Promise<OffCycleChangeView[]> {
  const rows = await readRows(ctx, { ...(ids ? { ids } : {}), ...(states ? { states } : {}) });
  const personIds = [...new Set(rows.flatMap(row => (row.personId ? [row.personId] : [])))];
  const names = personIds.length > 0 ? await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' }) : new Map<Id, string>();
  return rows.map(row => viewOfRow(row, row.personId ? names.get(row.personId) ?? '' : '', row.accessHidden));
}

async function oneView(ctx: OperationContext, id: Id): Promise<OffCycleChangeView> {
  const [view] = await viewsOf(ctx, [id]);
  if (!view) throw new HuvelaError('not_found', { params: { subject: 'off_cycle_change' }, message: 'compensation: no off-cycle change' });
  return view;
}

/** One Off-cycle Pay Change, as the viewer may see it. */
export const offCycleChange = defineQuery('compensation.offCycleChange', async (ctx, input: { id: Id }): Promise<OffCycleChangeView> => oneView(ctx, input.id));

/** The Off-cycle Pay Changes the viewer reaches, newest first; by state when asked. */
export const offCycleChanges = defineQuery('compensation.offCycleChanges', async (ctx, input: { states?: readonly OffCycleState[] | null }): Promise<OffCycleChangeView[]> =>
  viewsOf(ctx, null, input.states && input.states.length > 0 ? input.states : undefined));
