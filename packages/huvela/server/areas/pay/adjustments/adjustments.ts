/**
 * Collective Adjustments (ADR 0170; ADR 0062, point 4): a readjustment clause of a
 * Collective Agreement applied to the base pay of the people it covers from its data-base.
 *
 * - `planCollectiveAdjustment`: from an approved Clause Version on `pay.readjustment_rate` or
 *   `pay.readjustment_fixed_amount` and one Legal Entity of its scope. The population is frozen:
 *   every relationship of the Legal Entity in force on the effect date, with the base pay since the
 *   previous data-base, whether a person confirmed the agreement applies to it, and whether each
 *   earlier increase's reason is compensable at the data-base. The pack proposes the rows
 *   (`pay.adjustment.planRows`); a country without a pack is `unsupported`.
 * - `reviseAdjustmentRow`: a payroll analyst settles a row (an amount, never below the base pay in
 *   force) or excludes it, with a note; a previewed adjustment returns to draft.
 * - `previewCollectiveAdjustment`: every row to apply is checked as its Movement would be (the base
 *   pay group's validation, the floor included, under the reason `collective_adjustment`) and against
 *   the base pay it was planned on; a refused or stale row is left for review; other areas'
 *   reviewers add warnings that never block.
 * - `submitCollectiveAdjustment`: a previewed adjustment with nothing left for review opens one
 *   Approval Case (`pay.collective_adjustment`: an HR stage, then a payroll approver stage) over its
 *   rows. Its decision applies it in the deciding transaction, all or none, as one `pay_change`
 *   Movement Batch (reason `collective_adjustment`) effective on the data-base; each later interval
 *   a retroactive clause reaches is corrected with that Movement as origin; a relationship that
 *   ended after the data-base gets a Period Impact and no Movement. A row whose base pay changed
 *   meanwhile returns the adjustment to draft instead. Applying again changes nothing.
 * - `withdrawCollectiveAdjustment`: before it applies, with a reason; its case is cancelled.
 * - Reads: `collectiveAdjustment` (the rows through the access module, Data Class `compensation`;
 *   rows outside the viewer's population are counted, never shown), `listCollectiveAdjustments`,
 *   `readjustmentClauses` (the clauses an adjustment can be planned from).
 *
 * Every route needs the Host Permission `huvela.pay.manage` (the routes check it); the rows are
 * read through the access module.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { type Resolution, cancelCase, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { packFor, portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { locksTouching, reportWrite } from '../../../kernel/periods';
import { type AgreementDetail, type ClauseVersionView, type ClauseView, type MoneyValue, type RuleEntry, applicabilityReadings, getAgreement, listAgreements } from '../../../kernel/rules';
import { employmentContext, getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import { applyDecidedBatch, movementReasonsOf, relationshipsIn } from '../../people';
import { type BasePayFact, type PayUnit, basePayGroup, basePayMany, basePaySegments, validateBasePay } from '../base';
import {
  type AdjustmentState, type BasisSegment, canEdit, canWithdraw, carriedSegments, isStale, revisionRefusal, stateAfterResolution, submissionRefusal,
} from './domain/adjustment';
import { notFound, refuse } from './errors';
import { collectiveAdjustmentApplied, collectiveAdjustmentStream } from './events';
import { ADJUSTMENT_REASON, ADJUSTMENT_REQUEST, ROWS_CAPABILITY, adjustmentToday, collectiveAdjustmentKind } from './kinds';
import {
  type ExplanationLine, PLANNABLE_PARAMETERS, type PlannedRow, type PlanningSegment, type PlanningSubject, type ReadjustmentClause, type RowOffset, type RowSegment,
  type RowState, type RowWarning, adjustmentRowReviewers, payAdjustmentPort, readjustmentCeiling, readjustmentFixedAmount, readjustmentOffsetsPriorRaises,
  readjustmentProportionality, readjustmentRate,
} from './ports';
import { payAdjustment, payAdjustmentRow } from './schema';

type AdjustmentRecord = typeof payAdjustment.$inferSelect;
type RowRecord = typeof payAdjustmentRow.$inferSelect;

/** How far ahead the rebuild reads base pay: rows already recorded for the future are carried too. */
const HORIZON_YEARS = 10;

// ---------------------------------------------------------------------------------------------
// Views

export interface AdjustmentCounts {
  readonly resolved: number;
  readonly needsReview: number;
  readonly excluded: number;
  readonly leavers: number;
}

export interface AdjustmentSummary {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly agreementId: Id;
  readonly clauseId: Id;
  readonly clauseVersionId: Id;
  readonly title: string;
  readonly effectDate: LocalDate;
  readonly previousDataBase: LocalDate;
  readonly state: AdjustmentState;
  readonly retroactive: boolean;
  readonly counts: AdjustmentCounts;
  readonly approvalCaseId: Id | null;
  readonly movementBatchId: Id | null;
  readonly createdAt: Instant;
  readonly appliedAt: Instant | null;
  readonly version: number;
}

export interface AdjustmentRowView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly displayName: string;
  readonly state: RowState;
  readonly reason: string | null;
  /**
   * The amounts, the explanation, the offsets, the later intervals and the note are `compensation`:
   * left out (and named in `hidden`) when the viewer's rule does not cover it.
   */
  readonly oldAmount?: string | null;
  readonly plannedAmount?: string | null;
  readonly proposedAmount?: string | null;
  readonly explanation?: readonly ExplanationLine[];
  readonly offsets?: readonly RowOffset[];
  readonly segments?: readonly RowSegment[];
  readonly note?: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit | null;
  readonly leaver: boolean;
  readonly endedOn: LocalDate | null;
  readonly revised: boolean;
  readonly warnings: readonly RowWarning[];
  readonly movementId: Id | null;
  /** Closed periods applying the row would touch (Period Locks that pinned its base pay). */
  readonly closedPeriods: number;
  readonly hidden: readonly string[];
  readonly version: number;
}

export interface AdjustmentView extends AdjustmentSummary {
  readonly terms: ReadjustmentClause;
  readonly packCode: string;
  readonly packRelease: string;
  readonly note: string | null;
  readonly rows: readonly AdjustmentRowView[];
  /** Rows about relationships outside the viewer's population: counted, never shown. */
  readonly hiddenRows: number;
  readonly can: { readonly revise: boolean; readonly preview: boolean; readonly submit: boolean; readonly withdraw: boolean };
}

function countsOf(rows: readonly Pick<RowRecord, 'state' | 'leaver'>[]): AdjustmentCounts {
  return {
    resolved: rows.filter(row => row.state === 'resolved').length,
    needsReview: rows.filter(row => row.state === 'needs_review').length,
    excluded: rows.filter(row => row.state === 'excluded').length,
    leavers: rows.filter(row => row.state === 'resolved' && row.leaver).length,
  };
}

function summaryOf(row: AdjustmentRecord, rows: readonly Pick<RowRecord, 'state' | 'leaver'>[], legalEntityName: string): AdjustmentSummary {
  return {
    id: row.id,
    legalEntityId: row.legalEntityId,
    legalEntityName,
    agreementId: row.agreementId,
    clauseId: row.clauseId,
    clauseVersionId: row.clauseVersionId,
    title: row.title,
    effectDate: row.effectDate,
    previousDataBase: row.previousDataBase,
    state: row.state,
    retroactive: row.retroactive,
    counts: countsOf(rows),
    approvalCaseId: row.approvalCaseId,
    movementBatchId: row.movementBatchId,
    createdAt: row.createdAt,
    appliedAt: row.appliedAt,
    version: row.version,
  };
}

// ---------------------------------------------------------------------------------------------
// Records

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** The adjustment, or `not_found`; locked until the command commits with `lock`. */
export async function findAdjustment(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<AdjustmentRecord> {
  const query = ctx.tx.select().from(payAdjustment)
    .where(and(eq(payAdjustment.organizationId, ctx.organization.id), eq(payAdjustment.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('pay_collective_adjustment');
  return row;
}

async function rowsOf(ctx: OperationContext, adjustmentId: Id): Promise<RowRecord[]> {
  return ctx.tx.select().from(payAdjustmentRow)
    .where(and(eq(payAdjustmentRow.organizationId, ctx.organization.id), eq(payAdjustmentRow.adjustmentId, adjustmentId)))
    .orderBy(asc(payAdjustmentRow.createdAt), asc(payAdjustmentRow.id));
}

async function updateAdjustment(ctx: CommandContext, row: AdjustmentRecord, values: Partial<typeof payAdjustment.$inferInsert>): Promise<AdjustmentRecord> {
  const [updated] = await ctx.tx.update(payAdjustment).set({ ...values, version: row.version + 1 })
    .where(and(eq(payAdjustment.organizationId, ctx.organization.id), eq(payAdjustment.id, row.id)))
    .returning();
  return updated!;
}

async function updateRow(ctx: CommandContext, row: RowRecord, values: Partial<typeof payAdjustmentRow.$inferInsert>): Promise<void> {
  await ctx.tx.update(payAdjustmentRow).set({ ...values, version: row.version + 1 })
    .where(and(eq(payAdjustmentRow.organizationId, ctx.organization.id), eq(payAdjustmentRow.id, row.id)));
}

const auditSubject = (row: AdjustmentRecord) => ({ kind: collectiveAdjustmentKind, id: row.id, legalEntityId: row.legalEntityId });

// ---------------------------------------------------------------------------------------------
// Reading the clause

interface ReadClause {
  readonly detail: AgreementDetail;
  readonly clause: ClauseView;
  readonly version: ClauseVersionView;
  readonly principalId: Id;
  readonly terms: ReadjustmentClause;
}

const isMoney = (value: unknown): value is MoneyValue =>
  typeof value === 'object' && value !== null && typeof (value as { amount?: unknown }).amount === 'string' && typeof (value as { currency?: unknown }).currency === 'string';

/** The value each readjustment parameter has in the agreement's clauses in effect on the date. */
function companionValues(detail: AgreementDetail): ReadonlyMap<string, RuleEntry> {
  const out = new Map<string, RuleEntry>();
  for (const clause of detail.clauses) {
    const key = clause.parameter?.key;
    if (!key || clause.current === null || clause.current.value === null || out.has(key)) continue;
    out.set(key, clause.current.value);
  }
  return out;
}

/** The approved readjustment Clause Version and every term of the agreement the planner reads with it. */
async function readClause(ctx: OperationContext, input: { agreementId: Id; clauseVersionId: Id; legalEntityId: Id }): Promise<ReadClause> {
  const detail = await getAgreement(ctx, { id: input.agreementId });
  const clause = detail.clauses.find(item => item.versions.some(version => version.id === input.clauseVersionId));
  const version = clause?.versions.find(item => item.id === input.clauseVersionId);
  if (!clause || !version) throw notFound('agreement_clause_version');
  if (version.state !== 'approved') throw refuse('domain_rule_violated', 'clause_not_approved', ['clauseVersionId']);
  if (!clause.parameter || !PLANNABLE_PARAMETERS.includes(clause.parameter.key)) throw refuse('domain_rule_violated', 'clause_not_readjustment', ['clauseVersionId']);
  if (version.value === null) throw refuse('domain_rule_violated', 'clause_narrative', ['clauseVersionId']);
  if (!detail.scope.some(line => line.legalEntityId === input.legalEntityId)) throw refuse('domain_rule_violated', 'outside_scope', ['legalEntityId']);
  const owner = clause.agreementId === detail.id ? detail : detail.addenda.find(item => item.id === clause.agreementId) ?? detail;
  const effectDate = version.effectFrom ?? owner.validFrom;
  const values = new Map(companionValues(await getAgreement(ctx, { id: input.agreementId, on: effectDate })));
  values.set(clause.parameter.key, version.value);
  const fixed = values.get(readjustmentFixedAmount.key);
  const ceiling = values.get(readjustmentCeiling.key);
  const terms: ReadjustmentClause = {
    agreementTitle: detail.title,
    clauseNumber: clause.number,
    text: version.text,
    effectDate,
    previousDataBase: LocalDate.addYears(effectDate, -1),
    rate: values.get(readjustmentRate.key) ?? null,
    fixedAmount: isMoney(fixed) ? fixed : null,
    ceiling: isMoney(ceiling) ? ceiling : null,
    proportionality: values.get(readjustmentProportionality.key) ?? null,
    offsetsPriorRaises: values.get(readjustmentOffsetsPriorRaises.key) === true,
  };
  return { detail, clause, version, principalId: detail.principalId ?? detail.id, terms };
}

// ---------------------------------------------------------------------------------------------
// The population

interface DecisionValue {
  readonly agreementId?: unknown;
  readonly target?: unknown;
  readonly state?: unknown;
  readonly outcome?: unknown;
}

/** Whether a person confirmed that the agreement applies to the relationship on the date (its own decision, else its Establishment's). */
async function covered(ctx: OperationContext, agreementId: Id, relationshipId: Id, date: LocalDate): Promise<boolean> {
  let readings: Awaited<ReturnType<typeof applicabilityReadings>>;
  try {
    readings = await applicabilityReadings(ctx, { relationshipId, date });
  }
  catch (error) {
    if (error instanceof HuvelaError) return false;
    throw error;
  }
  const decisions = readings
    .filter(reading => reading.state === 'known')
    .map(reading => (reading as { value: DecisionValue }).value)
    .filter(value => value.agreementId === agreementId);
  const decision = decisions.find(value => value.target === 'relationship') ?? decisions.find(value => value.target === 'establishment');
  return decision !== undefined && decision.state === 'confirmed' && decision.outcome === 'applies';
}

/** The base pay intervals from the effect date on, as a row keeps them. */
const basisOf = (segments: readonly PlanningSegment[], effectDate: LocalDate): BasisSegment[] => segments
  .filter(segment => LocalDate.compare(segment.to, effectDate) >= 0)
  .sort((a, b) => LocalDate.compare(a.from, b.from))
  .map(segment => ({ from: LocalDate.max(segment.from, effectDate), rowId: segment.rowId, amount: segment.amount }));

interface Member {
  readonly subject: PlanningSubject;
  readonly personId: Id;
}

/** The base pay of relationships from the previous data-base, with each increase's compensability, clipped to each one's last day. */
async function planningSegments(ctx: OperationContext, relationships: readonly { readonly id: Id; readonly end: LocalDate | null }[], from: LocalDate, effectDate: LocalDate): Promise<Map<Id, PlanningSegment[]>> {
  const horizon = LocalDate.addYears(LocalDate.max(adjustmentToday(ctx), effectDate), HORIZON_YEARS);
  const read = await basePaySegments(ctx, { relationshipIds: relationships.map(item => item.id), from, to: horizon });
  const movementIds = [...read.values()].flatMap(list => list.map(segment => segment.movementId)).filter((id): id is Id => id !== null);
  const reasons = await movementReasonsOf(ctx, { movementIds });
  const out = new Map<Id, PlanningSegment[]>();
  for (const relationship of relationships) {
    const end = relationship.end;
    const list = (read.get(relationship.id) ?? [])
      .filter(segment => end === null || LocalDate.compare(segment.from, end) <= 0)
      .map(segment => ({
        from: segment.from,
        to: end === null ? segment.to : LocalDate.min(segment.to, end),
        amount: segment.amount,
        currency: segment.currency,
        payUnit: segment.payUnit,
        rowId: segment.rowId,
        compensable: segment.movementId === null ? null : reasons.get(segment.movementId)?.compensableAtDataBase ?? null,
      }));
    out.set(relationship.id, list);
  }
  return out;
}

/** Whether a relationship works at one of the Establishments on the date (`null`: every Establishment). */
async function worksAt(ctx: OperationContext, relationshipId: Id, date: LocalDate, establishments: ReadonlySet<Id> | null): Promise<boolean> {
  if (establishments === null) return true;
  const context = await employmentContext(ctx, { relationshipId, date }).catch((error: unknown) => {
    if (error instanceof HuvelaError) return null;
    throw error;
  });
  return context !== null && context.establishment !== 'unknown' && establishments.has(context.establishment.id);
}

/**
 * The frozen population: every relationship of the Legal Entity in force on the effect date at an
 * Establishment the agreement's scope names (all of them when a scope line names none).
 */
async function populationOf(ctx: OperationContext, input: { legalEntityId: Id; principalId: Id; terms: ReadjustmentClause; establishments: ReadonlySet<Id> | null }): Promise<Member[]> {
  const { effectDate } = input.terms;
  // Planning is an act of the Organization authorised by `huvela.pay.manage`: every relationship is
  // in the plan, and the rows are read back through the access module.
  const inForce = await relationshipsIn(ctx, { legalEntityIds: [input.legalEntityId], on: effectDate, reader: 'organization' });
  const relationships: (typeof inForce)[number][] = [];
  for (const relationship of inForce) {
    if (await worksAt(ctx, relationship.id, effectDate, input.establishments)) relationships.push(relationship);
  }
  const segments = await planningSegments(ctx, relationships, input.terms.previousDataBase, effectDate);
  const out: Member[] = [];
  for (const relationship of relationships) {
    out.push({
      personId: relationship.personId,
      subject: {
        relationshipId: relationship.id,
        start: relationship.start,
        end: relationship.end,
        applies: await covered(ctx, input.principalId, relationship.id, effectDate),
        segments: segments.get(relationship.id) ?? [],
      },
    });
  }
  return out;
}

/** The base pay intervals of some relationships from the effect date on, as recorded now. */
async function currentBasis(ctx: OperationContext, rows: readonly Pick<RowRecord, 'relationshipId' | 'endedOn'>[], effectDate: LocalDate): Promise<Map<Id, BasisSegment[]>> {
  const segments = await planningSegments(ctx, rows.map(row => ({ id: row.relationshipId, end: row.endedOn })), effectDate, effectDate);
  return new Map([...segments].map(([id, list]) => [id, basisOf(list, effectDate)]));
}

// ---------------------------------------------------------------------------------------------
// Commands

export interface PlanAdjustmentInput {
  /** A chosen id (the demo); a new one otherwise. */
  readonly id?: Id | null;
  readonly agreementId: Id;
  readonly clauseVersionId: Id;
  readonly legalEntityId: Id;
}

const OPEN_STATES: readonly AdjustmentState[] = ['draft', 'previewed', 'pending', 'applied'];

function rowValues(ctx: OperationContext, adjustmentId: Id, member: Member, planned: PlannedRow, effectDate: LocalDate) {
  return {
    organizationId: ctx.organization.id,
    adjustmentId,
    relationshipId: member.subject.relationshipId,
    personId: member.personId,
    state: planned.state,
    reason: planned.reason,
    oldAmount: planned.oldAmount,
    plannedAmount: planned.proposedAmount,
    proposedAmount: planned.proposedAmount,
    explanation: planned.explanation,
    offsets: planned.offsets,
    segments: planned.segments,
    basis: basisOf(member.subject.segments, effectDate),
    currency: planned.currency,
    payUnit: planned.payUnit,
    leaver: planned.leaver,
    endedOn: planned.leaver ? member.subject.end : null,
  };
}

/**
 * Plans a Collective Adjustment from an approved readjustment Clause Version for one Legal Entity
 * of its scope: the population is frozen and the pack proposes one row per relationship. One
 * adjustment per Clause Version and Legal Entity, unless the earlier one was withdrawn.
 */
export const planCollectiveAdjustment = defineCommand('pay.planCollectiveAdjustment', async (ctx, input: PlanAdjustmentInput): Promise<AdjustmentView> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const read = await readClause(ctx, input);
  const { effectDate } = read.terms;
  const [taken] = await ctx.tx.select({ id: payAdjustment.id, state: payAdjustment.state }).from(payAdjustment)
    .where(and(
      eq(payAdjustment.organizationId, ctx.organization.id),
      eq(payAdjustment.clauseVersionId, input.clauseVersionId),
      eq(payAdjustment.legalEntityId, entity.id),
      inArray(payAdjustment.state, [...OPEN_STATES]),
    ))
    .limit(1);
  if (taken) throw refuse('domain_rule_violated', 'already_planned', ['clauseVersionId'], { state: taken.state });
  const port = portFor(entity, payAdjustmentPort, effectDate);
  const pack = packFor(entity);
  const lines = read.detail.scope.filter(line => line.legalEntityId === entity.id);
  const establishments = lines.some(line => line.establishmentId === null) ? null : new Set(lines.map(line => line.establishmentId).filter((id): id is Id => id !== null));
  const members = await populationOf(ctx, { legalEntityId: entity.id, principalId: read.principalId, terms: read.terms, establishments });
  const planned = port.planRows(read.terms, members.map(member => member.subject), effectDate);
  const byId = new Map(planned.map(row => [row.relationshipId, row]));
  const [created] = await ctx.tx.insert(payAdjustment).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    legalEntityId: entity.id,
    agreementId: read.detail.id,
    clauseId: read.clause.id,
    clauseVersionId: read.version.id,
    title: `${read.detail.title} — ${read.clause.number}`,
    effectDate,
    previousDataBase: read.terms.previousDataBase,
    terms: read.terms,
    packCode: pack.code,
    packRelease: pack.release,
    state: 'draft',
    retroactive: LocalDate.compare(effectDate, adjustmentToday(ctx)) < 0,
    requestedBy: actorOf(ctx),
  }).returning();
  const values = members.flatMap((member) => {
    const row = byId.get(member.subject.relationshipId);
    return row ? [rowValues(ctx, created!.id, member, row, effectDate)] : [];
  });
  if (values.length > 0) await ctx.tx.insert(payAdjustmentRow).values(values);
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.planned',
    subject: auditSubject(created!),
    changes: [{ table: payAdjustment, id: created!.id, fields: [payAdjustment.clauseVersionId, payAdjustment.effectDate, { column: payAdjustment.state, to: 'draft' }] }],
  });
  return viewOf(ctx, created!);
});

/** The form field each revision refusal names. */
const REVISION_FIELDS = {
  note_required: 'note',
  not_covered: 'state',
  amount_required: 'proposedAmount',
  amount_invalid: 'proposedAmount',
  below_current: 'proposedAmount',
} as const;

/** Why an excluded row is excluded: the agreement's own reason stays, any other is the revision's. */
const excludedReason = (reason: string | null): string => (reason === 'not_covered' ? reason : 'excluded_on_revision');

export interface ReviseRowInput {
  readonly adjustmentId: Id;
  readonly relationshipId: Id;
  /** `resolved` with the amount on the effect date, or `excluded`. */
  readonly state: 'resolved' | 'excluded';
  readonly proposedAmount?: string | null;
  /** Why: required, kept with the row. */
  readonly note: string;
}

/**
 * Settles or excludes one row of an adjustment nobody is deciding yet, with a note. A settled amount
 * is never below the base pay in force on the effect date and is carried into the later intervals;
 * the row is planned again on the base pay recorded now. A previewed adjustment returns to draft.
 * Send the adjustment's version.
 */
export const reviseAdjustmentRow = defineCommand('pay.reviseAdjustmentRow', async (ctx, input: ReviseRowInput): Promise<AdjustmentView> => {
  const adjustment = await findAdjustment(ctx, input.adjustmentId, { lock: true });
  ctx.expectVersion(adjustment.version);
  if (!canEdit(adjustment.state)) throw refuse('domain_rule_violated', 'not_editable', null, { state: adjustment.state });
  const [row] = (await rowsOf(ctx, adjustment.id)).filter(item => item.relationshipId === input.relationshipId);
  // Only a row the actor may read with its amounts may be revised.
  const readable = ctx.can(ROWS_CAPABILITY) ? (await readRows(ctx, adjustment)).find(item => item.id === row?.id) : undefined;
  if (!row || !readable || readable.accessHidden.length > 0) throw notFound('pay_adjustment_row');
  const basis = (await currentBasis(ctx, [row], adjustment.effectDate)).get(row.relationshipId) ?? [];
  const note = input.note.trim();
  const proposedAmount = input.state === 'resolved' ? input.proposedAmount?.trim() || null : null;
  const currency = row.currency ?? (await getLegalEntity(ctx, { id: adjustment.legalEntityId })).currency;
  const refusal = revisionRefusal({
    rowReason: row.reason,
    rowState: row.state,
    state: input.state,
    proposedAmount,
    amountOnEffectDate: basis[0]?.amount ?? null,
    currency,
    note,
  });
  if (refusal) throw refuse('invalid_input', refusal, [REVISION_FIELDS[refusal]]);
  const segments = input.state === 'resolved' ? carriedSegments(basis, proposedAmount!, currency) : [];
  await updateRow(ctx, row, {
    state: input.state,
    reason: input.state === 'excluded' ? excludedReason(row.reason) : null,
    proposedAmount: input.state === 'resolved' ? proposedAmount : null,
    currency,
    segments,
    basis,
    note,
    revised: true,
    warnings: [],
  });
  const updated = await updateAdjustment(ctx, adjustment, { state: 'draft' });
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.row_revised',
    subject: { kind: collectiveAdjustmentKind, id: adjustment.id, legalEntityId: adjustment.legalEntityId, personId: row.personId, employmentRelationshipId: row.relationshipId },
    reason: note,
    changes: [
      { table: payAdjustmentRow, id: row.id, fields: [{ column: payAdjustmentRow.state, from: row.state, to: input.state }, payAdjustmentRow.proposedAmount] },
      ...(adjustment.state === 'draft' ? [] : [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: 'draft' }] }]),
    ],
  });
  return viewOf(ctx, updated);
});

/**
 * The demo's way through rows left for review: each excluded with the note, without the access
 * check of a person's revision (the demo load is nobody's reading). A previewed adjustment returns
 * to draft. Answers how many rows it excluded.
 */
export async function excludeRowsLeftForReview(ctx: CommandContext, input: { adjustmentId: Id; note: string }): Promise<number> {
  const adjustment = await findAdjustment(ctx, input.adjustmentId, { lock: true });
  if (!canEdit(adjustment.state)) return 0;
  const rows = (await rowsOf(ctx, adjustment.id)).filter(row => row.state === 'needs_review');
  if (rows.length === 0) return 0;
  for (const row of rows) await updateRow(ctx, row, { state: 'excluded', reason: 'excluded_on_revision', proposedAmount: null, segments: [], note: input.note, revised: true });
  await updateAdjustment(ctx, adjustment, { state: 'draft' });
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.rows_excluded',
    subject: auditSubject(adjustment),
    reason: input.note,
    changes: rows.map(row => ({ table: payAdjustmentRow, id: row.id, fields: [{ column: payAdjustmentRow.state, from: row.state, to: 'excluded' }] })),
  });
  return rows.length;
}

/** The value on the effect date a row's Movement carries: the base pay in force then, with the proposed amount. */
function proposedFact(current: BasePayFact, amount: string): Record<string, unknown> {
  return { amount, payUnit: current.payUnit, unitDescription: current.unitDescription, payScheduleId: current.payScheduleId };
}

/**
 * Checks every row to apply as its Movement would be checked (the base pay group's validation under
 * the reason `collective_adjustment`, the floor included) and against the base pay it was planned
 * on; a refused or stale row is left for review with the reason. Other areas' reviewers add warnings
 * that never block. Send the adjustment's version.
 */
export const previewCollectiveAdjustment = defineCommand('pay.previewCollectiveAdjustment', async (ctx, input: { adjustmentId: Id }): Promise<AdjustmentView> => {
  const adjustment = await findAdjustment(ctx, input.adjustmentId, { lock: true });
  ctx.expectVersion(adjustment.version);
  if (!canEdit(adjustment.state)) throw refuse('domain_rule_violated', 'not_editable', null, { state: adjustment.state });
  const entity = await getLegalEntity(ctx, { id: adjustment.legalEntityId });
  const rows = (await rowsOf(ctx, adjustment.id)).filter(row => row.state === 'resolved');
  const basis = await currentBasis(ctx, rows, adjustment.effectDate);
  const facts = await basePayMany(ctx, { relationshipIds: rows.map(row => row.relationshipId), date: adjustment.effectDate });
  const checked = new Map<Id, string | null>();
  for (const row of rows) {
    if (isStale(row.basis, basis.get(row.relationshipId) ?? [])) {
      checked.set(row.id, 'stale');
      continue;
    }
    const reading = facts.get(row.relationshipId);
    if (row.leaver || !reading || reading.state !== 'known' || row.proposedAmount === null) {
      checked.set(row.id, row.leaver ? null : 'no_base_pay');
      continue;
    }
    const { issues } = await validateBasePay(ctx, {
      before: reading.value,
      proposed: proposedFact(reading.value, row.proposedAmount),
      context: { relationshipId: row.relationshipId, legalEntityId: entity.id, country: entity.country, effectiveDate: adjustment.effectDate, reason: { reasonClass: ADJUSTMENT_REASON } },
    });
    checked.set(row.id, issues[0] ? issues[0].labelKey.split('.').at(-1) ?? 'refused' : null);
  }
  const reviewed = rows.filter(row => checked.get(row.id) === null && row.proposedAmount !== null && row.currency !== null && row.payUnit !== null);
  const warnings: RowWarning[] = [];
  for (const reviewer of adjustmentRowReviewers()) {
    warnings.push(...await reviewer.review(ctx, {
      legalEntityId: adjustment.legalEntityId,
      effectDate: adjustment.effectDate,
      rows: reviewed.map(row => ({ relationshipId: row.relationshipId, proposedAmount: row.proposedAmount!, currency: row.currency!, payUnit: row.payUnit! })),
    }));
  }
  for (const row of rows) {
    const reason = checked.get(row.id) ?? null;
    await updateRow(ctx, row, {
      ...(reason === null ? {} : { state: 'needs_review' as const, reason }),
      warnings: warnings.filter(warning => warning.relationshipId === row.relationshipId),
    });
  }
  const updated = await updateAdjustment(ctx, adjustment, { state: 'previewed', previewedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.previewed',
    subject: auditSubject(adjustment),
    changes: [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: 'previewed' }] }],
  });
  return viewOf(ctx, updated);
});

/**
 * Submits a previewed adjustment with nothing left for review: one Approval Case over its rows, an
 * HR stage and then a payroll approver stage. A row whose base pay changed since it was planned is
 * refused: preview again. Send the adjustment's version.
 */
export const submitCollectiveAdjustment = defineCommand('pay.submitCollectiveAdjustment', async (ctx, input: { adjustmentId: Id }): Promise<AdjustmentView> => {
  const adjustment = await findAdjustment(ctx, input.adjustmentId, { lock: true });
  ctx.expectVersion(adjustment.version);
  const rows = await rowsOf(ctx, adjustment.id);
  const refusal = submissionRefusal(adjustment.state, rows);
  if (refusal) throw refuse('domain_rule_violated', refusal, null, { state: adjustment.state });
  const applying = rows.filter(row => row.state === 'resolved');
  const basis = await currentBasis(ctx, applying, adjustment.effectDate);
  const stale = applying.filter(row => isStale(row.basis, basis.get(row.relationshipId) ?? []));
  if (stale.length > 0) throw refuse('domain_rule_violated', 'rows_stale', null, { count: stale.length });
  const opened = await openCase(ctx, {
    requestType: ADJUSTMENT_REQUEST,
    subject: auditSubject(adjustment),
    revision: `${adjustment.id}:${adjustment.version}`,
    facts: { legal_entity: adjustment.legalEntityId, size: applying.length },
    members: applying.map(row => row.relationshipId),
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'not_coverable');
  const updated = await updateAdjustment(ctx, adjustment, { state: 'pending', approvalCaseId: opened.caseId, submittedAt: ctx.clock.now(), note: null });
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.submitted',
    subject: auditSubject(adjustment),
    changes: [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: 'pending' }, payAdjustment.approvalCaseId] }],
  });
  return viewOf(ctx, updated);
});

/** Withdraws an adjustment before it applies, with a reason; the case deciding it is cancelled. Send the adjustment's version. */
export const withdrawCollectiveAdjustment = defineCommand('pay.withdrawCollectiveAdjustment', async (ctx, input: { adjustmentId: Id; reason: string }): Promise<AdjustmentView> => {
  const adjustment = await findAdjustment(ctx, input.adjustmentId, { lock: true });
  ctx.expectVersion(adjustment.version);
  if (!canWithdraw(adjustment.state)) throw refuse('domain_rule_violated', 'not_withdrawable', null, { state: adjustment.state });
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  // Withdrawn first, so the case's own resolution finds nothing left to do.
  const updated = await updateAdjustment(ctx, adjustment, { state: 'withdrawn', note: reason });
  if (adjustment.state === 'pending' && adjustment.approvalCaseId) await cancelCase(ctx, { caseId: adjustment.approvalCaseId, reason });
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.withdrawn',
    subject: auditSubject(adjustment),
    reason,
    changes: [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: 'withdrawn' }] }],
  });
  return viewOf(ctx, updated);
});

// ---------------------------------------------------------------------------------------------
// The decision and the application

/** Returns an adjustment to its author with the rows that stopped it, left for review. */
async function returnToDraft(ctx: CommandContext, adjustment: AdjustmentRecord, rows: readonly RowRecord[], reason: string, action: string): Promise<void> {
  for (const row of rows) await updateRow(ctx, row, { state: 'needs_review', reason });
  await updateAdjustment(ctx, adjustment, { state: 'draft', note: reason });
  await recordAuditEvent(ctx, {
    action,
    subject: auditSubject(adjustment),
    reason,
    changes: [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: 'draft' }] }],
  });
}

/**
 * Applies an approved adjustment, all or none: the batch of its rows effective on the data-base,
 * the later intervals corrected with each row's Movement as origin, a Period Impact for each leaver.
 * A stale or refused row returns it to draft instead.
 */
async function applyAdjustment(ctx: CommandContext, adjustment: AdjustmentRecord, caseId: Id | null): Promise<void> {
  const rows = (await rowsOf(ctx, adjustment.id)).filter(row => row.state === 'resolved');
  const basis = await currentBasis(ctx, rows, adjustment.effectDate);
  const stale = rows.filter(row => isStale(row.basis, basis.get(row.relationshipId) ?? []));
  if (stale.length > 0) return returnToDraft(ctx, adjustment, stale, 'stale', 'pay.collective_adjustment.returned_stale');
  const applying = rows.filter(row => !row.leaver && row.proposedAmount !== null);
  const facts = await basePayMany(ctx, { relationshipIds: applying.map(row => row.relationshipId), date: adjustment.effectDate });
  let movementIds: Readonly<Record<string, Id>> = {};
  let batchId: Id | null = null;
  if (applying.length > 0) {
    const changes = applying.map((row) => {
      const reading = facts.get(row.relationshipId);
      if (!reading || reading.state !== 'known') throw refuse('domain_rule_violated', 'no_base_pay');
      return { relationshipId: row.relationshipId, changes: { base_pay: proposedFact(reading.value, row.proposedAmount!) } };
    });
    const result = await applyDecidedBatch(ctx, { type: 'pay_change', effectiveDate: adjustment.effectDate, reasonCode: ADJUSTMENT_REASON, rows: changes, caseId });
    if (result.status === 'refused') {
      return returnToDraft(ctx, adjustment, applying.filter(row => result.relationshipIds.includes(row.relationshipId)), 'refused_at_apply', 'pay.collective_adjustment.returned_refused');
    }
    movementIds = result.movementIds;
    batchId = result.batchId;
  }
  const reason = `${adjustment.title}: readjustment from ${adjustment.effectDate}`;
  for (const row of applying) {
    const movementId = movementIds[row.relationshipId]!;
    for (const segment of row.segments) {
      const [reading] = [...(await basePayMany(ctx, { relationshipIds: [row.relationshipId], date: segment.from })).values()];
      if (!reading || reading.state !== 'known') continue;
      await basePayGroup.correct(ctx, { relationshipId: row.relationshipId, value: { ...reading.value, amount: segment.newAmount }, from: segment.from, reason, movementId });
    }
    await updateRow(ctx, row, { movementId });
  }
  const leavers = rows.filter(row => row.leaver);
  for (const row of leavers) {
    await reportWrite(ctx, {
      stream: collectiveAdjustmentStream.name,
      subjectId: row.relationshipId,
      from: adjustment.effectDate,
      to: row.endedOn === null ? null : LocalDate.addDays(row.endedOn, 1),
      cause: { kind: 'pay_collective_adjustment', id: adjustment.id },
    });
  }
  await updateAdjustment(ctx, adjustment, { state: 'applied', appliedAt: ctx.clock.now(), movementBatchId: batchId, note: null });
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.applied',
    subject: auditSubject(adjustment),
    changes: [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: 'applied' }, payAdjustment.movementBatchId] }],
  });
  await publish(ctx, collectiveAdjustmentApplied, {
    subject: auditSubject(adjustment),
    data: {
      adjustmentId: adjustment.id,
      legalEntityId: adjustment.legalEntityId,
      effectDate: adjustment.effectDate,
      movementBatchId: batchId,
      relationshipIds: applying.map(row => row.relationshipId),
      leaverIds: leavers.map(row => row.relationshipId),
    },
  });
}

/**
 * The effect of the adjustment's Approval Case, in the deciding transaction: approval applies it
 * (or returns it to draft when a row went stale or is refused); a return sends it back to draft;
 * anything else withdraws it. A case that is not the adjustment's current one, or an adjustment no
 * longer pending, is left alone, so a second delivery changes nothing. The demo passes no case.
 */
export async function resolveCollectiveAdjustment(ctx: CommandContext, input: { adjustmentId: Id; caseId: Id | null; state: Resolution['state'] }): Promise<void> {
  const adjustment = await findAdjustment(ctx, input.adjustmentId, { lock: true });
  if (adjustment.state !== 'pending' || adjustment.approvalCaseId !== input.caseId) return;
  const next = stateAfterResolution(input.state);
  if (next === 'apply') return applyAdjustment(ctx, adjustment, input.caseId);
  await updateAdjustment(ctx, adjustment, { state: next, note: input.state });
  await recordAuditEvent(ctx, {
    action: next === 'draft' ? 'pay.collective_adjustment.returned' : 'pay.collective_adjustment.closed',
    subject: auditSubject(adjustment),
    reason: input.state,
    changes: [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: next }] }],
  });
}

/** The demo's way through the decision: a pending adjustment with no case, applied as its case would. */
export async function applyWithoutCase(ctx: CommandContext, adjustmentId: Id): Promise<void> {
  const adjustment = await findAdjustment(ctx, adjustmentId, { lock: true });
  if (adjustment.state !== 'previewed') return;
  const pending = await updateAdjustment(ctx, adjustment, { state: 'pending', submittedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'pay.collective_adjustment.submitted',
    subject: auditSubject(adjustment),
    changes: [{ table: payAdjustment, id: adjustment.id, fields: [{ column: payAdjustment.state, from: adjustment.state, to: 'pending' }] }],
  });
  await applyAdjustment(ctx, pending, null);
}

// ---------------------------------------------------------------------------------------------
// Reads

interface ProjectedRowFields {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly state: RowState;
  readonly reason: string | null;
  readonly oldAmount: string | null;
  readonly plannedAmount: string | null;
  readonly proposedAmount: string | null;
  readonly explanation: readonly ExplanationLine[];
  readonly offsets: readonly RowOffset[];
  readonly segments: readonly RowSegment[];
  readonly note: string | null;
  readonly currency: string | null;
  readonly payUnit: PayUnit | null;
  readonly leaver: boolean;
  readonly endedOn: LocalDate | null;
  readonly revised: boolean;
  readonly warnings: readonly RowWarning[];
  readonly movementId: Id | null;
  readonly version: number;
}

/** The rows of an adjustment the viewer reaches, through the access module (amounts are `compensation`). */
async function readRows(ctx: OperationContext, adjustment: AdjustmentRecord) {
  return readWithAccess<ProjectedRowFields>(ctx, {
    capability: ROWS_CAPABILITY,
    subjectKind: collectiveAdjustmentKind,
    subject: { person: payAdjustmentRow.personId, relationship: payAdjustmentRow.relationshipId, legalEntity: payAdjustment.legalEntityId },
    tables: [payAdjustmentRow, payAdjustment],
    describe: { adjustment: adjustment.id },
    query: ({ where, select }) => ctx.tx.select({
      id: payAdjustmentRow.id,
      relationshipId: payAdjustmentRow.relationshipId,
      personId: payAdjustmentRow.personId,
      state: payAdjustmentRow.state,
      reason: payAdjustmentRow.reason,
      oldAmount: payAdjustmentRow.oldAmount,
      plannedAmount: payAdjustmentRow.plannedAmount,
      proposedAmount: payAdjustmentRow.proposedAmount,
      explanation: payAdjustmentRow.explanation,
      offsets: payAdjustmentRow.offsets,
      segments: payAdjustmentRow.segments,
      note: payAdjustmentRow.note,
      currency: payAdjustmentRow.currency,
      payUnit: payAdjustmentRow.payUnit,
      leaver: payAdjustmentRow.leaver,
      endedOn: payAdjustmentRow.endedOn,
      revised: payAdjustmentRow.revised,
      warnings: payAdjustmentRow.warnings,
      movementId: payAdjustmentRow.movementId,
      version: payAdjustmentRow.version,
      ...select,
    })
      .from(payAdjustmentRow)
      .innerJoin(payAdjustment, and(eq(payAdjustment.organizationId, payAdjustmentRow.organizationId), eq(payAdjustment.id, payAdjustmentRow.adjustmentId)))
      .where(and(eq(payAdjustmentRow.organizationId, ctx.organization.id), eq(payAdjustmentRow.adjustmentId, adjustment.id), where))
      .orderBy(asc(payAdjustmentRow.createdAt), asc(payAdjustmentRow.id)) as unknown as Promise<readonly ProjectedRowFields[]>,
  });
}

/** Closed periods touched by a row from the effect date. */
async function closedPeriodsOf(ctx: OperationContext, relationshipId: Id, from: LocalDate): Promise<number> {
  return (await locksTouching(ctx, { timeline: 'pay.base_pay', subjectId: relationshipId, interval: { from, to: null } })).length;
}

async function viewOf(ctx: OperationContext, adjustment: AdjustmentRecord): Promise<AdjustmentView> {
  const all = await rowsOf(ctx, adjustment.id);
  // Without the Host Permission behind the rows' capability nobody's row is shown: all are counted as hidden.
  const projected = ctx.can(ROWS_CAPABILITY) ? await readRows(ctx, adjustment) : [];
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(projected.map(row => row.personId).filter((id): id is Id => id !== undefined))], purpose: 'everyday' });
  const entity = await getLegalEntity(ctx, { id: adjustment.legalEntityId });
  const rows: AdjustmentRowView[] = [];
  for (const row of projected) {
    if (!row.relationshipId || !row.personId || !row.state) continue;
    const hidden = new Set(row.accessHidden);
    rows.push({
      id: row.id,
      relationshipId: row.relationshipId,
      personId: row.personId,
      displayName: names.get(row.personId) ?? '',
      state: row.state,
      reason: row.reason ?? null,
      ...(hidden.has('oldAmount') ? {} : { oldAmount: row.oldAmount ?? null }),
      ...(hidden.has('plannedAmount') ? {} : { plannedAmount: row.plannedAmount ?? null }),
      ...(hidden.has('proposedAmount') ? {} : { proposedAmount: row.proposedAmount ?? null }),
      ...(hidden.has('explanation') ? {} : { explanation: row.explanation ?? [] }),
      ...(hidden.has('offsets') ? {} : { offsets: row.offsets ?? [] }),
      ...(hidden.has('segments') ? {} : { segments: row.segments ?? [] }),
      ...(hidden.has('note') ? {} : { note: row.note ?? null }),
      currency: row.currency ?? null,
      payUnit: row.payUnit ?? null,
      leaver: row.leaver ?? false,
      endedOn: row.endedOn ?? null,
      revised: row.revised ?? false,
      warnings: row.warnings ?? [],
      movementId: row.movementId ?? null,
      closedPeriods: row.state === 'resolved' && adjustment.state !== 'applied' ? await closedPeriodsOf(ctx, row.relationshipId, adjustment.effectDate) : 0,
      hidden: row.accessHidden,
      version: row.version ?? 1,
    });
  }
  const summary = summaryOf(adjustment, all, entity.displayName);
  return {
    ...summary,
    terms: adjustment.terms,
    packCode: adjustment.packCode,
    packRelease: adjustment.packRelease,
    note: adjustment.note,
    rows,
    hiddenRows: all.length - rows.length,
    can: {
      revise: canEdit(adjustment.state),
      preview: canEdit(adjustment.state),
      submit: submissionRefusal(adjustment.state, all) === null,
      withdraw: canWithdraw(adjustment.state),
    },
  };
}

/** One Collective Adjustment with the rows the viewer reaches. */
export const collectiveAdjustment = defineQuery('pay.collectiveAdjustment', async (ctx, input: { adjustmentId: Id }): Promise<AdjustmentView> => {
  return viewOf(ctx, await findAdjustment(ctx, input.adjustmentId));
});

/** The Organization's Collective Adjustments, newest first, with their counts (no personal data). */
export const listCollectiveAdjustments = defineQuery('pay.collectiveAdjustments', async (ctx, input: { legalEntityId?: Id | null; state?: AdjustmentState | null }): Promise<AdjustmentSummary[]> => {
  const records = await ctx.tx.select().from(payAdjustment)
    .where(and(
      eq(payAdjustment.organizationId, ctx.organization.id),
      input.legalEntityId ? eq(payAdjustment.legalEntityId, input.legalEntityId) : undefined,
      input.state ? eq(payAdjustment.state, input.state) : undefined,
    ))
    .orderBy(desc(payAdjustment.effectDate), desc(payAdjustment.createdAt));
  if (records.length === 0) return [];
  const rows = await ctx.tx.select({ adjustmentId: payAdjustmentRow.adjustmentId, state: payAdjustmentRow.state, leaver: payAdjustmentRow.leaver }).from(payAdjustmentRow)
    .where(and(eq(payAdjustmentRow.organizationId, ctx.organization.id), inArray(payAdjustmentRow.adjustmentId, records.map(record => record.id))));
  const names = new Map<Id, string>();
  for (const id of new Set(records.map(record => record.legalEntityId))) names.set(id, (await getLegalEntity(ctx, { id })).displayName);
  return records.map(record => summaryOf(record, rows.filter(row => row.adjustmentId === record.id), names.get(record.legalEntityId) ?? ''));
});

/** A readjustment clause an adjustment can be planned from, with the Legal Entities of its scope. */
export interface ReadjustmentClauseView {
  readonly agreementId: Id;
  readonly agreementTitle: string;
  readonly clauseId: Id;
  readonly clauseNumber: string;
  readonly clauseTitle: string;
  readonly parameterKey: string;
  readonly clauseVersionId: Id;
  readonly revision: number;
  readonly effectDate: LocalDate;
  readonly legalEntities: readonly { readonly id: Id; readonly name: string; readonly adjustmentId: Id | null }[];
}

/** The approved readjustment Clause Versions of every agreement, newest effect first, with the adjustments already planned from them. */
export const readjustmentClauses = defineQuery('pay.readjustmentClauses', async (ctx, _input: Record<string, never>): Promise<ReadjustmentClauseView[]> => {
  const planned = await ctx.tx.select({ id: payAdjustment.id, clauseVersionId: payAdjustment.clauseVersionId, legalEntityId: payAdjustment.legalEntityId, state: payAdjustment.state }).from(payAdjustment)
    .where(eq(payAdjustment.organizationId, ctx.organization.id));
  const out: ReadjustmentClauseView[] = [];
  for (const summary of (await listAgreements(ctx, {})).agreements) {
    if (summary.principalId !== null) continue;
    const detail = await getAgreement(ctx, { id: summary.id });
    for (const clause of detail.clauses) {
      if (!clause.parameter || !PLANNABLE_PARAMETERS.includes(clause.parameter.key)) continue;
      const owner = clause.agreementId === detail.id ? detail : detail.addenda.find(item => item.id === clause.agreementId) ?? detail;
      for (const version of clause.versions) {
        if (version.state !== 'approved' || version.value === null) continue;
        const entities = new Map(detail.scope.map(line => [line.legalEntityId, line.legalEntityName]));
        out.push({
          agreementId: detail.id,
          agreementTitle: detail.title,
          clauseId: clause.id,
          clauseNumber: clause.number,
          clauseTitle: clause.title,
          parameterKey: clause.parameter.key,
          clauseVersionId: version.id,
          revision: version.revision,
          effectDate: version.effectFrom ?? owner.validFrom,
          legalEntities: [...entities].map(([id, name]) => ({
            id,
            name,
            adjustmentId: planned.find(item => item.clauseVersionId === version.id && item.legalEntityId === id && item.state !== 'withdrawn')?.id ?? null,
          })),
        });
      }
    }
  }
  return out.sort((a, b) => LocalDate.compare(b.effectDate, a.effectDate));
});

/** The Request Type's effect, wired by `./registration.ts`. */
export const onAdjustmentResolved = (ctx: CommandContext, resolution: Resolution): Promise<void> =>
  resolveCollectiveAdjustment(ctx, { adjustmentId: resolution.subject.id, caseId: resolution.caseId, state: resolution.state });
