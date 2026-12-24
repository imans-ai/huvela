/**
 * Planning and calibration (ADR 0062).
 *
 * - `propose`: a planner proposes a row of their budget unit, or of a unit below it (the planner
 *   above revises rows of the sheets below); the components resolve to one absolute new pay on the
 *   pay in force, guided by the matrix, reviewed against the range and flagged. Every change is an
 *   immutable Proposal Revision, guarded by the row's Expected Version. Nobody proposes their own
 *   row: the area Grant never covers it, and a row planned by compensation is refused here.
 * - `submitSheet` / `returnSheet`: `open → submitted → returned | accepted`. A planner submitting
 *   upward accepts the submitted sheets below theirs; the planner above or compensation returns a
 *   sheet with a note.
 * - `startCalibration`: once every sheet is submitted; from then only compensation edits.
 * - `calibrate`: compensation's revision of a row in calibration, with the same guidance, and the
 *   specialist's `review_requested` mark (no reason shown).
 */
import { and, eq } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { ASSIGNMENT_GROUP, factsMany } from '../../people';
import { reviewPayProposal } from '../structures';
import { BASE_PAY } from '../structures/review';
import { format, parse } from '../structures/domain/decimal';
import { consumption } from './domain/budget';
import { type ComponentPercents, type RowFlag, componentsProblem, flagsOf, guidelineFor, increasePercent, resolveNewPay } from './domain/guidance';
import { subtreeOf } from './domain/hierarchy';
import { MANAGE, PLAN, actorOf, notFound, optionalText, refuse, requirePermission, reviewToday } from './kinds';
import { baselinesOf, basisChanged, nodesOf } from './population';
import { performanceSignal } from './ports';
import { type ProposalGuidance, type RevisionRole, compensationReview, compensationReviewParticipant, compensationReviewRevision, compensationReviewSheet } from './schema';
import {
  type ParticipantRow, type ReviewRow, type SheetRow, budgetUnitsOf, findParticipant, findReview, participantSubject, requireState, reviewSubject, sheetsOf,
  updateParticipant, updateReview, updateSheet, writeSubject,
} from './store';

const LONGEST_JUSTIFICATION = 2000;

const recordOf = (value: unknown): Readonly<Record<string, unknown>> | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null);

export interface ProposeInput {
  readonly participantId: Id;
  /** Percents of the current pay, by component of the review (`{ merit: '3.5' }`). */
  readonly components: ComponentPercents;
  /** Exact pay in the current Pay Unit, mutually exclusive with component percentages. */
  readonly absoluteAmount?: string | null;
  /** A new Job (a promotion), when the review has the `promotion` component. */
  readonly newJobId?: Id | null;
  /** The planning band, when the review's signal source is `planning_band`. */
  readonly planningBand?: string | null;
  readonly justification?: string | null;
}

export interface CalibrateInput extends ProposeInput {
  /** Marks the row for a specialist's attention (`review_requested`); no reason is shown. */
  readonly reviewRequested?: boolean;
}

export interface ProposalView {
  readonly participantId: Id;
  readonly revision: number;
  readonly newAmount: string;
  readonly flags: readonly RowFlag[];
  readonly guidance: ProposalGuidance;
  readonly consumption: string | null;
  readonly version: number;
}

/** The Movement a proposal becomes: its type and the absolute values of the fact groups it changes. */
export interface ProposedChanges {
  readonly type: 'pay_change' | 'job_change';
  readonly reasonCode: string;
  readonly changes: Readonly<Record<string, unknown>>;
  readonly currentAmount: string;
  readonly payUnit: string;
}

/** The fact groups in force for a row, laid under the proposal: base pay at the new amount, and a new Job for a promotion. */
export async function proposedChanges(
  ctx: CommandContext,
  row: Pick<ParticipantRow, 'relationshipId'>,
  review: Pick<ReviewRow, 'effectiveDate'>,
  proposal: { readonly newAmount: string; readonly newJobId: Id | null; readonly components: ComponentPercents },
): Promise<ProposedChanges> {
  const facts = (await factsMany(ctx, { relationshipIds: [row.relationshipId], date: review.effectiveDate, groups: [BASE_PAY, ASSIGNMENT_GROUP] })).get(row.relationshipId);
  const pay = facts?.groups[BASE_PAY];
  const basePay = pay?.state === 'known' ? recordOf(pay.value) : null;
  const amount = basePay?.amount;
  const payUnit = basePay?.payUnit;
  if (!basePay || typeof amount !== 'string' || typeof payUnit !== 'string') throw refuse('domain_rule_violated', 'no_pay', ['participantId']);
  const changes: Record<string, unknown> = { [BASE_PAY]: { ...basePay, amount: proposal.newAmount } };
  if (proposal.newJobId) {
    const assignment = facts?.groups[ASSIGNMENT_GROUP];
    const current = assignment?.state === 'known' ? recordOf(assignment.value) : null;
    if (!current) throw refuse('domain_rule_violated', 'no_assignment', ['newJobId']);
    changes[ASSIGNMENT_GROUP] = { ...current, jobId: proposal.newJobId };
  }
  const promotion = proposal.newJobId !== null || (proposal.components.promotion !== undefined && proposal.components.promotion !== '0');
  const reasonCode = promotion ? 'promotion' : proposal.components.merit !== undefined && proposal.components.merit !== '0' ? 'merit' : 'adjustment';
  return { type: proposal.newJobId ? 'job_change' : 'pay_change', reasonCode, changes, currentAmount: amount, payUnit };
}

interface Computed {
  readonly components: ComponentPercents;
  readonly newAmount: string;
  readonly newJobId: Id | null;
  readonly planningBand: string | null;
  readonly justification: string | null;
  readonly guidance: ProposalGuidance;
  readonly flags: readonly RowFlag[];
  readonly consumption: string | null;
}

export async function reviseStaleProposal(ctx: CommandContext, review: ReviewRow, row: ParticipantRow, input: ProposeInput) {
  return writeRevision(ctx, row, await compute(ctx, review, row, input), 'calibrator');
}

/** Resolves, guides, reviews and flags a proposal; refuses one that breaks a rule. */
async function compute(ctx: CommandContext, review: ReviewRow, row: ParticipantRow, input: CalibrateInput): Promise<Computed> {
  const components: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.components ?? {})) if (typeof value === 'string' && value.trim() !== '') components[key] = value.trim();
  const issue = componentsProblem(components, review.components);
  if (issue) throw refuse('invalid_input', issue.rule, issue.field);
  const newJobId = input.newJobId ?? null;
  if (newJobId !== null && !review.components.includes('promotion')) throw refuse('invalid_input', 'component_not_in_review', ['newJobId']);
  const justification = optionalText(input.justification);
  if (justification !== null && justification.length > LONGEST_JUSTIFICATION) throw refuse('invalid_input', 'too_long', ['justification']);
  const planningBand = review.signalSource === 'planning_band' ? optionalText(input.planningBand) : null;

  const live = (await baselinesOf(ctx, [{ relationshipId: row.relationshipId, jobId: row.baseline.jobId, unitId: row.baseline.unitId }], reviewToday(ctx))).get(row.relationshipId);
  const current = await proposedChanges(ctx, row, review, { newAmount: '0', newJobId: null, components: {} });
  const absolute = optionalText(input.absoluteAmount);
  if (absolute !== null && (!/^\d{1,15}(\.\d{1,2})?$/.test(absolute) || Object.keys(components).length > 0)) {
    throw refuse('invalid_input', 'absolute_amount', ['absoluteAmount']);
  }
  const newAmount = absolute === null ? resolveNewPay(current.currentAmount, components) : format(parse(absolute), 2);
  const changes = await proposedChanges(ctx, row, review, { newAmount, newJobId, components });

  let signal: ProposalGuidance['signal'] = null;
  if (review.signalSource === 'planning_band') signal = { band: planningBand, source: 'planning_band', contested: false };
  if (review.signalSource === 'performance') {
    const port = performanceSignal();
    if (port.status === 'supported') {
      const released = (await port.port.releasedResults(ctx, { relationshipIds: [row.relationshipId], asOf: review.periodTo })).get(row.relationshipId) ?? null;
      signal = { band: released?.band.code ?? null, source: 'performance', contested: released?.contested ?? false };
      if (released) await port.port.recordUse(ctx, { resultVersionId: released.resultVersionId, purpose: 'pay_review', reference: { kind: 'compensation_review_participant', id: row.id } });
    }
    else {
      signal = { band: null, source: 'performance_unsupported', contested: false };
    }
  }
  const guideline = guidelineFor(review.matrix, { band: signal?.band ?? null, rangePosition: live?.rangePosition ?? row.baseline.rangePosition, proration: row.proration });
  const payReview = await reviewPayProposal(ctx, {
    subject: { relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    type: changes.type,
    effectiveDate: review.effectiveDate,
    reasonCode: changes.reasonCode,
    changes: changes.changes,
  });
  const rangeWarnings = payReview.warnings.map(warning => warning.code);
  const outcome = flagsOf({
    components: absolute === null ? components : { merit: increasePercent(current.currentAmount, newAmount) ?? '0' },
    guideline,
    mode: review.matrix.mode,
    justification,
    rangeWarnings,
    basisChanged: basisChanged(row.baseline, live),
    protectedLeave: row.protectedLeave === true,
    reviewRequested: input.reviewRequested ?? row.reviewRequested,
    signalContested: signal?.contested ?? false,
  });
  const error = outcome.errors[0];
  if (error) throw refuse('domain_rule_violated', error, ['justification']);
  return {
    components,
    newAmount,
    newJobId,
    planningBand,
    justification,
    guidance: { row: guideline.row, column: guideline.column, cell: guideline.cell, proratedTarget: guideline.proratedTarget, rangeWarnings, signal },
    flags: outcome.flags,
    consumption: consumption(current.currentAmount, newAmount, current.payUnit),
  };
}

async function writeRevision(ctx: CommandContext, row: ParticipantRow, computed: Computed, role: RevisionRole, extra: { reviewRequested?: boolean } = {}): Promise<{ row: ParticipantRow; revisionId: Id }> {
  const number = row.revision + 1;
  const [revision] = await ctx.tx.insert(compensationReviewRevision).values({
    organizationId: ctx.organization.id,
    reviewId: row.reviewId,
    participantId: row.id,
    personId: row.personId,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    number,
    role,
    author: actorOf(ctx),
    components: computed.components,
    newAmount: computed.newAmount,
    newJobId: computed.newJobId,
    planningBand: computed.planningBand,
    justification: computed.justification,
    guidance: computed.guidance,
    flags: computed.flags,
    consumption: computed.consumption,
  }).returning({ id: compensationReviewRevision.id });
  const updated = await updateParticipant(ctx, row, {
    components: computed.components,
    newAmount: computed.newAmount,
    newJobId: computed.newJobId,
    planningBand: computed.planningBand,
    justification: computed.justification,
    guidance: computed.guidance,
    flags: computed.flags,
    consumption: computed.consumption,
    revision: number,
    ...(extra.reviewRequested === undefined ? {} : { reviewRequested: extra.reviewRequested }),
  });
  return { row: updated, revisionId: revision!.id };
}

const viewOf = (row: ParticipantRow): ProposalView => ({
  participantId: row.id,
  revision: row.revision,
  newAmount: row.newAmount ?? '',
  flags: row.flags ?? [],
  guidance: row.guidance!,
  consumption: row.consumption,
  version: row.version,
});

/** The actor's role on a row: the planner of its unit, a planner above it, or none. */
async function plannerRole(ctx: OperationContext, row: ParticipantRow): Promise<'planner' | 'planner_above' | null> {
  const person = await linkedPersonOf(ctx);
  if (person === null) return null;
  const units = await budgetUnitsOf(ctx, row.reviewId);
  const nodes = nodesOf(units);
  const own = units.find(unit => unit.id === row.budgetUnitId);
  if (own?.plannerPersonId === person) return 'planner';
  const above = units.some(unit => unit.plannerPersonId === person && subtreeOf(nodes, unit.id).has(row.budgetUnitId));
  return above ? 'planner_above' : null;
}

async function sheetOf(ctx: OperationContext, budgetUnitId: Id, options: { lock?: boolean } = {}): Promise<SheetRow> {
  const query = ctx.tx.select().from(compensationReviewSheet)
    .where(and(eq(compensationReviewSheet.organizationId, ctx.organization.id), eq(compensationReviewSheet.budgetUnitId, budgetUnitId)));
  const [sheet] = options.lock ? await query.for('update') : await query;
  if (!sheet) throw notFound('compensation_review_sheet');
  return sheet;
}

/** The same planning gate is used during import preview and when committing a proposal. */
export async function editableProposal(ctx: OperationContext, participantId: Id, lock = false) {
  requirePermission(ctx, PLAN);
  const row = await findParticipant(ctx, participantId, { lock });
  if (row.personId === await linkedPersonOf(ctx)) throw new HuvelaError('no_access');
  await authorize(ctx, { capability: PLAN, subject: writeSubject(row), classes: ['compensation', 'compensation_planning'] });
  const review = await findReview(ctx, row.reviewId);
  requireState(review, ['planning']);
  if (row.state !== 'included') throw refuse('domain_rule_violated', 'row_excluded', ['participantId']);
  if (row.plannedByCompensation) throw refuse('domain_rule_violated', 'planned_by_compensation', ['participantId']);
  const role = await plannerRole(ctx, row);
  if (role === null) throw refuse('domain_rule_violated', 'not_planner', ['participantId']);
  const sheet = await sheetOf(ctx, row.budgetUnitId);
  const editable = role === 'planner' ? sheet.state === 'open' || sheet.state === 'returned' : sheet.state !== 'accepted';
  if (!editable) throw refuse('domain_rule_violated', 'sheet_not_open', ['participantId'], { state: sheet.state });
  return { row, review, role };
}

/** A planner's proposal for one row of their budget units. Send the row's version. */
export const propose = defineCommand('compensation.proposeReviewRow', async (ctx, input: ProposeInput): Promise<ProposalView> => {
  const { row, review, role } = await editableProposal(ctx, input.participantId, true);
  ctx.expectVersion(row.version);
  const computed = await compute(ctx, review, row, input);
  const written = await writeRevision(ctx, row, computed, role);
  await recordAuditEvent(ctx, {
    action: 'compensation.review.proposed',
    subject: participantSubject(row),
    changes: [
      { table: compensationReviewParticipant, id: row.id, fields: [compensationReviewParticipant.components, compensationReviewParticipant.newAmount, compensationReviewParticipant.justification] },
      { table: compensationReviewRevision, id: written.revisionId, fields: [compensationReviewRevision.number] },
    ],
  });
  return viewOf(written.row);
});

/** Submits a Planner Sheet upward; the submitted sheets below it are accepted. Send the sheet's version. */
export const submitSheet = defineCommand('compensation.submitReviewSheet', async (ctx, input: { sheetId: Id }): Promise<{ readonly sheetId: Id; readonly state: SheetRow['state']; readonly version: number }> => {
  requirePermission(ctx, PLAN);
  const [sheet] = await ctx.tx.select().from(compensationReviewSheet)
    .where(and(eq(compensationReviewSheet.organizationId, ctx.organization.id), eq(compensationReviewSheet.id, input.sheetId)))
    .for('update');
  if (!sheet) throw notFound('compensation_review_sheet');
  ctx.expectVersion(sheet.version);
  const review = await findReview(ctx, sheet.reviewId);
  requireState(review, ['planning']);
  if (sheet.state !== 'open' && sheet.state !== 'returned') throw refuse('domain_rule_violated', 'sheet_not_open', null, { state: sheet.state });
  const person = await linkedPersonOf(ctx);
  const units = await budgetUnitsOf(ctx, review.id);
  const nodes = nodesOf(units);
  const allowed = person !== null && units.some(unit => unit.plannerPersonId === person && subtreeOf(nodes, unit.id).has(sheet.budgetUnitId));
  if (!allowed) throw refuse('domain_rule_violated', 'not_planner', ['sheetId']);
  const submitted = await updateSheet(ctx, sheet, { state: 'submitted', submittedAt: ctx.clock.now(), returnNote: null });
  const below = subtreeOf(nodes, sheet.budgetUnitId);
  for (const other of await sheetsOf(ctx, review.id)) {
    if (other.id !== sheet.id && below.has(other.budgetUnitId) && other.state === 'submitted') await updateSheet(ctx, other, { state: 'accepted' });
  }
  await recordAuditEvent(ctx, {
    action: 'compensation.review.sheet_submitted',
    subject: reviewSubject(review),
    changes: [{ table: compensationReviewSheet, id: sheet.id, fields: [{ column: compensationReviewSheet.state, from: sheet.state, to: 'submitted' }] }],
  });
  return { sheetId: submitted.id, state: submitted.state, version: submitted.version };
});

/** Returns a submitted sheet to its planner with a note: by a planner above it, or by compensation. Send the sheet's version. */
export const returnSheet = defineCommand('compensation.returnReviewSheet', async (ctx, input: { sheetId: Id; note: string }): Promise<{ readonly sheetId: Id; readonly state: SheetRow['state']; readonly version: number }> => {
  const note = optionalText(input.note);
  if (note === null) throw refuse('invalid_input', 'required', ['note']);
  const [sheet] = await ctx.tx.select().from(compensationReviewSheet)
    .where(and(eq(compensationReviewSheet.organizationId, ctx.organization.id), eq(compensationReviewSheet.id, input.sheetId)))
    .for('update');
  if (!sheet) throw notFound('compensation_review_sheet');
  ctx.expectVersion(sheet.version);
  const review = await findReview(ctx, sheet.reviewId);
  requireState(review, ['planning']);
  if (sheet.state !== 'submitted' && sheet.state !== 'accepted') throw refuse('domain_rule_violated', 'sheet_not_submitted', null, { state: sheet.state });
  const person = await linkedPersonOf(ctx);
  const units = await budgetUnitsOf(ctx, review.id);
  const nodes = nodesOf(units);
  const above = person !== null && units.some(unit => unit.id !== sheet.budgetUnitId && unit.plannerPersonId === person && subtreeOf(nodes, unit.id).has(sheet.budgetUnitId));
  if (!above && !ctx.can(MANAGE)) throw refuse('domain_rule_violated', 'not_planner_above', ['sheetId']);
  const returned = await updateSheet(ctx, sheet, { state: 'returned', returnNote: note });
  await recordAuditEvent(ctx, {
    action: 'compensation.review.sheet_returned',
    subject: reviewSubject(review),
    reason: note,
    changes: [{ table: compensationReviewSheet, id: sheet.id, fields: [{ column: compensationReviewSheet.state, from: sheet.state, to: 'returned' }] }],
  });
  return { sheetId: returned.id, state: returned.state, version: returned.version };
});

/** Moves a review to calibration once every sheet is submitted; the sheets are accepted. Send the review's version. */
export const startCalibration = defineCommand('compensation.startCalibration', async (ctx, input: { id: Id }): Promise<{ readonly id: Id; readonly state: ReviewRow['state']; readonly version: number }> => {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.id, { lock: true });
  ctx.expectVersion(review.version);
  requireState(review, ['planning']);
  const sheets = await sheetsOf(ctx, review.id);
  const open = sheets.filter(sheet => sheet.state === 'open' || sheet.state === 'returned').length;
  if (open > 0) throw refuse('domain_rule_violated', 'sheets_open', null, { count: String(open) });
  for (const sheet of sheets) if (sheet.state === 'submitted') await updateSheet(ctx, sheet, { state: 'accepted' });
  const updated = await updateReview(ctx, review, { state: 'calibration' });
  await recordAuditEvent(ctx, {
    action: 'compensation.review.calibration_started',
    subject: reviewSubject(review),
    changes: [{ table: compensationReview, id: review.id, fields: [{ column: compensationReview.state, from: 'planning', to: 'calibration' }] }],
  });
  return { id: updated.id, state: updated.state, version: updated.version };
});

/** Compensation's revision of a row in calibration. Send the row's version. */
export const calibrate = defineCommand('compensation.calibrateReviewRow', async (ctx, input: CalibrateInput): Promise<ProposalView> => {
  requirePermission(ctx, MANAGE);
  const row = await findParticipant(ctx, input.participantId, { lock: true });
  ctx.expectVersion(row.version);
  const review = await findReview(ctx, row.reviewId);
  requireState(review, ['calibration']);
  if (row.state !== 'included') throw refuse('domain_rule_violated', 'row_excluded', ['participantId']);
  if (row.landing !== 'pending') throw refuse('domain_rule_violated', 'row_decided', ['participantId']);
  await authorize(ctx, { capability: MANAGE, subject: writeSubject(row), classes: ['compensation', 'compensation_planning'] });
  const computed = await compute(ctx, review, row, input);
  const written = await writeRevision(ctx, row, computed, 'calibrator', input.reviewRequested === undefined ? {} : { reviewRequested: input.reviewRequested });
  await recordAuditEvent(ctx, {
    action: 'compensation.review.calibrated',
    subject: participantSubject(row),
    changes: [
      { table: compensationReviewParticipant, id: row.id, fields: [compensationReviewParticipant.components, compensationReviewParticipant.newAmount, compensationReviewParticipant.justification] },
      { table: compensationReviewRevision, id: written.revisionId, fields: [compensationReviewRevision.number] },
    ],
  });
  return viewOf(written.row);
});

/** Seeds reviewed, protected-blind adjustments. Calibration still owns validation and evidence. */
export const seedReviewAdjustments = defineCommand('compensation.seedReviewAdjustments', async (ctx, input: {
  reviewId: Id;
  adjustments: readonly { participantId: Id; relationshipId: Id; version: number; percent: string }[];
}): Promise<readonly ProposalView[]> => {
  requirePermission(ctx, MANAGE);
  const review = await findReview(ctx, input.reviewId, { lock: true });
  requireState(review, ['calibration']);
  if (!review.components.includes('adjustment') || !input.adjustments.length || new Set(input.adjustments.map(({ participantId }) => participantId)).size !== input.adjustments.length) {
    throw refuse('invalid_input', 'components_required', ['adjustments']);
  }
  const results = [];
  for (const adjustment of input.adjustments) {
    const row = await findParticipant(ctx, adjustment.participantId, { lock: true });
    if (row.reviewId !== review.id || row.relationshipId !== adjustment.relationshipId) throw notFound('compensation_review_participant');
    results.push(await calibrate(ctx, {
      participantId: row.id, components: { ...row.components, adjustment: adjustment.percent },
      newJobId: row.newJobId, planningBand: row.planningBand, justification: row.justification, reviewRequested: true,
    }, { expectedVersion: adjustment.version }));
  }
  return results;
});
