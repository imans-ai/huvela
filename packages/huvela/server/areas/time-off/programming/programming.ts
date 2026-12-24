/**
 * Vacation programming (ADR 0034): one internal operation, `program`, behind two doors, and what
 * follows it.
 *
 * - `programVacation` (employer door, `huvela.time_off.program`): places periods on a lot for one
 *   person; no Approval Case. The pack reviews them; an `error` refuses; each `exception` or
 *   `needs_review` needs a holder of `huvela.time_off.override` and a recorded reason. A programming
 *   that needs the worker's Acceptance waits for it; otherwise it is confirmed at once.
 * - `proposeVacation` / `submitVacationProposal` / `withdrawVacationProposal` (proposal door, the
 *   worker or a manager for a report): a proposal under the Request Type
 *   `time_off.vacation_proposal`, decided by the line manager (`onProposalResolved`). Approved with
 *   nothing left to decide, it is confirmed in the deciding transaction; otherwise it waits on HR's
 *   "to program" list, where `confirmProgramming` records the exceptions and asks the Acceptance.
 * - `recordProgrammingException`: HR records the decision on an exception before confirming.
 * - `acceptVacationChoices`: the worker accepts the agreement (through the documents kernel) and the
 *   programming completes.
 * - `issueVacationNotice`: HR issues the notice of a confirmed programming whose confirmation could
 *   not (the actor lacked `huvela.documents.manage`).
 * - `cancelProgramming`: cancels a programming before the vacation starts, with reversals.
 *
 * Confirmation writes one Absence per period (absences group), posts the days sold as a `cash_out`
 * on the lot (entitlements group), issues the notice, publishes `time-off.vacation.programmed.v1`
 * (with `late` when days pass the deadline) and tells the worker. Money is payroll's: nothing here
 * computes an amount.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type Resolution, cancelCase, defineRequestType, openCase } from '../../../kernel/approvals';
import { acceptanceStatus } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { REQUEST, authorizeAbout } from '../entitlements/access';
import { type Door, HOLDING_STATES, type ProgrammingState } from './domain/states';
import { notFound, refuse, refusedReview } from './errors';
import { vacationCancelled, vacationProgrammed } from './events';
import { type RelationshipFacts, checkInput, lotOf, regimeTypeCode, relationshipFacts, todayFor, vacationRulesFor } from './facts';
import { actorId, programmingKind } from './kinds';
import { thirteenthAdvance } from './thirteenth';
import { scheduleRiskAlerts } from './work';
import { cancelVacation, cashOut, recordVacation, release, reserve, reverseCashOutOf, settleReservation } from './links';
import { programmingSubject, vacationAcceptanceType, vacationProgrammedType, vacationProposalDecidedType } from './notices';
import { askChoicesAcceptance, canProduceDocuments, documentFacts, issueNotice } from './paperwork';
import type { ProgrammingIssue, StudentFacts, VacationRules, WorkerChoice } from './ports';
import { type StoredReview, timeOffProgrammingException, timeOffVacationPeriod, timeOffVacationProgramming } from './schema';

const PROGRAM = 'huvela.time_off.program';
const OVERRIDE = 'huvela.time_off.override';

type ProgrammingRow = typeof timeOffVacationProgramming.$inferSelect;
type PeriodRow = typeof timeOffVacationPeriod.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Inputs and results

export interface PeriodInput {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
}

/** The periods and the worker's legal choices, as both doors take them. */
export interface ChoicesInput {
  readonly periods: readonly PeriodInput[];
  readonly soldDays?: number;
  /** 1-based index of the period the days sold are paid with; the first by default. */
  readonly soldWithPeriod?: number;
  readonly soldRequestedOn?: LocalDate | null;
  readonly thirteenthAdvance?: boolean;
  readonly student?: StudentFacts | null;
  readonly note?: string | null;
}

/** A decision on an `exception` or `needs_review` check, by a holder of `huvela.time_off.override`. */
export interface ExceptionDecision {
  readonly code: string;
  readonly periodIndex: number | null;
  readonly reason: string;
  readonly evidenceDocumentId?: Id | null;
}

export interface ProgramVacationInput extends ChoicesInput {
  readonly relationshipId: Id;
  readonly lotId: Id;
  /** The day the notice is given; today by default. */
  readonly noticeOn?: LocalDate | null;
  readonly exceptions?: readonly ExceptionDecision[];
  /** For deterministic demo data. */
  readonly id?: Id;
}

export interface ProposeVacationInput extends ChoicesInput {
  readonly relationshipId: Id;
  readonly lotId: Id;
  /** Submit at once (default) or keep a draft. */
  readonly submit?: boolean;
  readonly id?: Id;
}

export interface ProgrammingResult {
  readonly id: Id;
  readonly state: ProgrammingState;
  readonly version: number;
  readonly issues: readonly ProgrammingIssue[];
  readonly acceptances: readonly WorkerChoice[];
}

// ---------------------------------------------------------------------------------------------
// The pieces of `program`

interface Prepared {
  readonly relationship: RelationshipFacts;
  readonly rules: VacationRules;
  readonly lot: Awaited<ReturnType<typeof lotOf>>;
  readonly review: StoredReview;
  readonly today: LocalDate;
}

const placedDays = (periods: readonly PeriodInput[]) => periods.reduce((sum, period) => sum + LocalDate.daysBetween(period.startsOn, period.endsOn) + 1, 0);

function validateChoices(input: ChoicesInput): void {
  if (input.periods.length === 0) throw refuse('invalid_input', 'no_periods', ['periods']);
  input.periods.forEach((period, index) => {
    if (LocalDate.compare(period.endsOn, period.startsOn) < 0) throw refuse('invalid_input', 'period_dates', ['periods', String(index)]);
  });
  const sold = input.soldDays ?? 0;
  if (!Number.isInteger(sold) || sold < 0) throw refuse('invalid_input', 'sold_days', ['soldDays']);
  const withPeriod = input.soldWithPeriod ?? 1;
  if (!Number.isInteger(withPeriod) || withPeriod < 1 || withPeriod > input.periods.length) throw refuse('invalid_input', 'sold_with_period', ['soldWithPeriod']);
}

/** Reviews a placement through the Country Pack. */
async function prepare(ctx: OperationContext, input: {
  relationshipId: Id;
  lotId: Id;
  door: Door;
  choices: ChoicesInput;
  programmingId: Id | null;
  ownHeld: number;
  noticeOn: LocalDate | null;
}): Promise<Prepared> {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const today = await todayFor(ctx, employment.legalEntityId);
  const relationship = await relationshipFacts(ctx, input.relationshipId, today);
  const rules = await vacationRulesFor(ctx, relationship.legalEntityId, today);
  if (!rules) throw refuse('domain_rule_violated', 'regime_unsupported');
  const lot = await lotOf(ctx, { relationshipId: relationship.id, lotId: input.lotId, asOf: today });
  if (!rules.regimes.includes(lot.regimeCode)) throw refuse('domain_rule_violated', 'regime_unsupported');
  const check = await checkInput(ctx, {
    relationship,
    regimeCode: lot.regimeCode,
    door: input.door,
    decidedOn: today,
    lot,
    programmingId: input.programmingId,
    ownHeld: input.ownHeld,
    periods: input.choices.periods,
    soldDays: input.choices.soldDays ?? 0,
    soldRequestedOn: input.choices.soldRequestedOn ?? (input.door === 'proposal' ? today : null),
    noticeOn: input.noticeOn ?? today,
    student: input.choices.student ?? null,
  });
  const review = rules.review(check);
  if (review.status === 'unsupported') throw refuse('domain_rule_violated', 'regime_unsupported');
  if (review.status === 'stale_dataset') throw refuse('domain_rule_violated', 'stale_dataset', null, { key: review.key, coverageUntil: review.coverageUntil });
  return { relationship, rules, lot, review: { ...review, reviewedOn: today, packRelease: review.pins[0]?.release ?? '' }, today };
}

const pendingChecks = (review: StoredReview) => review.issues.filter(issue => issue.level === 'exception' || issue.level === 'needs_review');
const errorChecks = (review: StoredReview) => review.issues.filter(issue => issue.level === 'error');

const decided = (issue: ProgrammingIssue, decisions: readonly ExceptionDecision[]) =>
  decisions.some(decision => decision.code === issue.code && (decision.periodIndex ?? null) === issue.periodIndex && decision.reason.trim().length > 0);

/** Refuses errors; with exceptions, requires the override Permission and a reason for each. */
function gate(ctx: OperationContext, review: StoredReview, decisions: readonly ExceptionDecision[]): void {
  const errors = errorChecks(review);
  if (errors.length > 0) throw refusedReview('review_errors', errors);
  const pending = pendingChecks(review);
  if (pending.length === 0) return;
  if (!ctx.can(OVERRIDE)) throw refusedReview('override_required', pending);
  const undecided = pending.filter(issue => !decided(issue, decisions));
  if (undecided.length > 0) throw refusedReview('exceptions_undecided', undecided);
}

async function recordExceptions(ctx: CommandContext, row: ProgrammingRow, review: StoredReview, decisions: readonly ExceptionDecision[]): Promise<void> {
  const decidedAt = ctx.clock.now();
  for (const issue of pendingChecks(review)) {
    const decision = decisions.find(item => item.code === issue.code && (item.periodIndex ?? null) === issue.periodIndex);
    if (!decision) continue;
    await ctx.tx.insert(timeOffProgrammingException).values({
      organizationId: ctx.organization.id,
      id: newId(),
      programmingId: row.id,
      relationshipId: row.relationshipId,
      personId: row.personId,
      legalEntityId: row.legalEntityId,
      revision: row.revision,
      checkCode: issue.code,
      level: issue.level === 'needs_review' ? 'needs_review' : 'exception',
      periodIndex: issue.periodIndex,
      reason: decision.reason.trim(),
      evidenceDocumentId: decision.evidenceDocumentId ?? null,
      acceptanceId: null,
      decidedBy: actorId(ctx),
      decidedAt,
    });
  }
}

/** The decisions already recorded for the programming's current revision. */
async function recordedDecisions(ctx: OperationContext, row: ProgrammingRow): Promise<ExceptionDecision[]> {
  const rows = await ctx.tx.select().from(timeOffProgrammingException)
    .where(and(eq(timeOffProgrammingException.organizationId, ctx.organization.id), eq(timeOffProgrammingException.programmingId, row.id), eq(timeOffProgrammingException.revision, row.revision)));
  return rows.map(item => ({ code: item.checkCode, periodIndex: item.periodIndex, reason: item.reason, evidenceDocumentId: item.evidenceDocumentId }));
}

async function writePeriods(ctx: CommandContext, row: ProgrammingRow, review: StoredReview): Promise<PeriodRow[]> {
  await ctx.tx.delete(timeOffVacationPeriod)
    .where(and(eq(timeOffVacationPeriod.organizationId, ctx.organization.id), eq(timeOffVacationPeriod.programmingId, row.id)));
  const values = review.periods.map((period, index) => ({
    organizationId: ctx.organization.id,
    id: newId(),
    programmingId: row.id,
    relationshipId: row.relationshipId,
    personId: row.personId,
    legalEntityId: row.legalEntityId,
    sequence: index + 1,
    startsOn: period.startsOn,
    endsOn: period.endsOn,
    days: period.days,
    lateDays: period.lateDays,
    payBy: period.payBy,
    absenceId: null,
  }));
  if (values.length === 0) return [];
  return ctx.tx.insert(timeOffVacationPeriod).values(values).returning();
}

async function periodsOf(ctx: OperationContext, programmingId: Id): Promise<PeriodRow[]> {
  return ctx.tx.select().from(timeOffVacationPeriod)
    .where(and(eq(timeOffVacationPeriod.organizationId, ctx.organization.id), eq(timeOffVacationPeriod.programmingId, programmingId)))
    .orderBy(asc(timeOffVacationPeriod.sequence));
}

/** Locks and returns a programming, or `not_found`. */
export async function lockProgramming(ctx: OperationContext, id: Id): Promise<ProgrammingRow> {
  const [row] = await ctx.tx.select().from(timeOffVacationProgramming)
    .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), eq(timeOffVacationProgramming.id, id)))
    .for('update');
  if (!row) throw notFound('time_off_vacation_programming');
  return row;
}

async function update(ctx: CommandContext, row: ProgrammingRow, changes: Partial<typeof timeOffVacationProgramming.$inferInsert>): Promise<ProgrammingRow> {
  const [updated] = await ctx.tx.update(timeOffVacationProgramming)
    .set({ ...changes, version: row.version + 1 })
    .where(and(eq(timeOffVacationProgramming.organizationId, ctx.organization.id), eq(timeOffVacationProgramming.id, row.id)))
    .returning();
  return updated!;
}

const heldDays = (row: ProgrammingRow, periods: readonly PeriodRow[]) =>
  (HOLDING_STATES.includes(row.state) && row.state !== 'confirmed' ? periods.reduce((sum, period) => sum + period.days, 0) + row.soldDays : 0);

const anchorsOf = (row: ProgrammingRow) => ({ id: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId });

const auditSubject = (row: ProgrammingRow) => ({
  kind: programmingKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
});

/** The programming's audit event, naming its periods and the exceptions decided on its current revision. */
async function audit(ctx: CommandContext, row: ProgrammingRow, action: string, reason?: string): Promise<void> {
  const periods = await periodsOf(ctx, row.id);
  const exceptions = await ctx.tx.select({ id: timeOffProgrammingException.id }).from(timeOffProgrammingException)
    .where(and(eq(timeOffProgrammingException.organizationId, ctx.organization.id), eq(timeOffProgrammingException.programmingId, row.id), eq(timeOffProgrammingException.revision, row.revision)));
  await recordAuditEvent(ctx, {
    action: `time-off.vacation_programming.${action}`,
    subject: auditSubject(row),
    ...(reason ? { reason } : {}),
    changes: [
      { table: timeOffVacationProgramming, id: row.id, fields: [{ column: timeOffVacationProgramming.state, to: row.state }, timeOffVacationProgramming.revision] },
      ...periods.map(period => ({ table: timeOffVacationPeriod, id: period.id, fields: [timeOffVacationPeriod.startsOn, timeOffVacationPeriod.endsOn, timeOffVacationPeriod.days] })),
      ...exceptions.map(exception => ({ table: timeOffProgrammingException, id: exception.id, fields: [timeOffProgrammingException.checkCode, timeOffProgrammingException.reason] })),
    ],
  });
}

/** The days a programming holds on its lot while it is not confirmed. */
async function hold(ctx: CommandContext, row: ProgrammingRow, review: StoredReview): Promise<void> {
  if (!row.lotId) return;
  await release(ctx, row.id);
  const first = review.periods[0];
  await reserve(ctx, { relationshipId: row.relationshipId, lotId: row.lotId, programmingId: row.id, days: placedDays(review.periods) + row.soldDays, startsOn: first?.startsOn ?? review.reviewedOn });
}

/**
 * Asks the worker's Acceptance when the review names their choices, or confirms. The paperwork
 * needs `huvela.documents.manage`; without it the programming waits on HR's list.
 */
async function advance(ctx: CommandContext, row: ProgrammingRow, prepared: Pick<Prepared, 'rules' | 'review' | 'lot'>, paperwork = canProduceDocuments(ctx)): Promise<ProgrammingRow> {
  const periods = await periodsOf(ctx, row.id);
  const choices = prepared.review.acceptances;
  if (choices.length > 0) {
    if (row.choicesAcceptanceId) {
      const status = await acceptanceStatus(ctx, { requestId: row.choicesAcceptanceId });
      if (status.state === 'accepted') return confirm(ctx, row, prepared, paperwork);
    }
    if (!paperwork) return update(ctx, row, { state: 'awaiting_programming' });
    const facts = await documentFacts(ctx, {
      row,
      periods,
      acquisition: { from: prepared.lot.earnFrom, to: prepared.lot.earnTo },
      choices,
      noticeOn: row.noticeOn ?? prepared.review.reviewedOn,
    });
    const asked = await askChoicesAcceptance(ctx, prepared.rules, row, facts);
    const updated = await update(ctx, row, { state: 'awaiting_acceptance', choicesDocumentId: asked.documentId, choicesAcceptanceId: asked.acceptanceId });
    await emit(ctx, { type: vacationAcceptanceType, recipients: [{ personId: row.personId }], subject: programmingSubject(updated), params: { startsOn: periods[0]?.startsOn ?? '' }, key: `vacation-acceptance:${row.id}:${row.revision}` });
    return updated;
  }
  return confirm(ctx, row, prepared, paperwork);
}

/** Writes the Absences, posts the cash-out, issues the notice and says so. */
async function confirm(ctx: CommandContext, row: ProgrammingRow, prepared: Pick<Prepared, 'rules' | 'review' | 'lot'>, paperwork = canProduceDocuments(ctx)): Promise<ProgrammingRow> {
  const periods = await periodsOf(ctx, row.id);
  const packData = { regime: row.regimeCode, programmingId: row.id, soldDays: row.soldDays, soldWithPeriod: row.soldWithPeriod, thirteenthAdvance: row.thirteenthAdvance };
  const typeCode = await regimeTypeCode(ctx, { legalEntityId: row.legalEntityId, regimeCode: row.regimeCode, on: prepared.review.reviewedOn });
  for (const period of periods) {
    const absenceId = await recordVacation(ctx, {
      relationshipId: row.relationshipId,
      typeCode,
      lotId: row.lotId,
      programmingId: row.id,
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      note: row.note,
      packData: { ...packData, lateDays: period.lateDays, payBy: period.payBy, sequence: period.sequence },
    });
    await ctx.tx.update(timeOffVacationPeriod).set({ absenceId })
      .where(and(eq(timeOffVacationPeriod.organizationId, ctx.organization.id), eq(timeOffVacationPeriod.id, period.id)));
  }
  const soldWith = periods.find(period => period.sequence === row.soldWithPeriod) ?? periods[0];
  if (row.soldDays > 0 && row.lotId && soldWith) await cashOut(ctx, { relationshipId: row.relationshipId, lotId: row.lotId, programmingId: row.id, days: row.soldDays, effectiveOn: soldWith.startsOn });
  await settleReservation(ctx, row.id);

  let updated = await update(ctx, row, { state: 'confirmed', confirmedAt: ctx.clock.now(), confirmedBy: actorId(ctx), noticeOn: row.noticeOn ?? prepared.review.reviewedOn });
  const windows = prepared.rules.windows({ regimeCode: row.regimeCode, earnTo: prepared.lot.earnTo, entitledDays: prepared.lot.earned, on: prepared.review.reviewedOn });
  const noticeDue = !('status' in windows) && windows.noticeDays > 0;
  if (noticeDue && paperwork) {
    const facts = await documentFacts(ctx, {
      row: updated,
      periods,
      acquisition: { from: prepared.lot.earnFrom, to: prepared.lot.earnTo },
      choices: prepared.review.acceptances,
      noticeOn: updated.noticeOn ?? prepared.review.reviewedOn,
    });
    const notice = await issueNotice(ctx, prepared.rules, updated, facts);
    updated = await update(ctx, updated, { noticeDocumentId: notice.documentId, noticeAcceptanceId: notice.acceptanceId });
  }
  await scheduleRiskAlerts(ctx, { relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId });
  const late = periods.some(period => period.lateDays > 0);
  await publish(ctx, vacationProgrammed, {
    subject: { kind: programmingKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { programmingId: row.id, relationshipId: row.relationshipId, lotId: row.lotId, late },
  });
  if (row.door === 'employer') {
    await emit(ctx, {
      type: vacationProgrammedType,
      recipients: [{ personId: row.personId }],
      subject: programmingSubject(updated),
      params: { startsOn: periods[0]?.startsOn ?? '', change: 'programmed' },
      key: `vacation-programmed:${row.id}`,
    });
  }
  return updated;
}

function resultOf(row: ProgrammingRow): ProgrammingResult {
  return { id: row.id, state: row.state, version: row.version, issues: row.review?.issues ?? [], acceptances: row.review?.acceptances ?? [] };
}

/** The 13th-advance election a vacation cites: the one of the year its first period starts in. */
async function electionFor(ctx: OperationContext, relationshipId: Id, choices: ChoicesInput): Promise<Id | null> {
  if (!choices.thirteenthAdvance) return null;
  const first = [...choices.periods].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn))[0];
  if (!first) return null;
  const election = await thirteenthAdvance(ctx, { relationshipId, year: LocalDate.parts(first.startsOn).year });
  if (!election) throw refuse('domain_rule_violated', 'thirteenth_not_elected', ['thirteenthAdvance']);
  return election.id;
}

async function insertProgramming(ctx: CommandContext, input: {
  id: Id;
  prepared: Prepared;
  door: Door;
  state: ProgrammingState;
  choices: ChoicesInput;
  noticeOn: LocalDate | null;
  onBehalf: boolean;
}): Promise<ProgrammingRow> {
  const { prepared, choices } = input;
  const [row] = await ctx.tx.insert(timeOffVacationProgramming).values({
    organizationId: ctx.organization.id,
    id: input.id,
    relationshipId: prepared.relationship.id,
    personId: prepared.relationship.personId,
    legalEntityId: prepared.relationship.legalEntityId,
    lotId: prepared.lot.id,
    regimeCode: prepared.lot.regimeCode,
    lotSequence: prepared.lot.sequence,
    absenceTypeCode: prepared.lot.absenceTypeCode,
    door: input.door,
    state: input.state,
    soldDays: choices.soldDays ?? 0,
    soldWithPeriod: choices.soldWithPeriod ?? 1,
    soldRequestedOn: (choices.soldDays ?? 0) > 0 ? choices.soldRequestedOn ?? prepared.today : null,
    thirteenthAdvance: choices.thirteenthAdvance ?? false,
    thirteenthElectionId: await electionFor(ctx, prepared.relationship.id, choices),
    student: choices.student ?? null,
    noticeOn: input.noticeOn,
    review: prepared.review,
    note: choices.note?.trim() || null,
    requestedBy: actorId(ctx),
    onBehalf: input.onBehalf,
  }).returning();
  await writePeriods(ctx, row!, prepared.review);
  return row!;
}

// ---------------------------------------------------------------------------------------------
// Employer door

export const programVacation = defineCommand('time-off.programVacation', async (ctx, input: ProgramVacationInput): Promise<ProgrammingResult> => {
  validateChoices(input);
  const probe = await relationshipFacts(ctx, input.relationshipId, input.periods[0]!.startsOn);
  await authorizeAbout(ctx, { capability: PROGRAM, relationship: probe });
  return program(ctx, input, canProduceDocuments(ctx));
});

/**
 * HR's programming once its authority is established: reviewed, gated, held on the lot and moved on
 * (to the worker's Acceptance, or confirmed). Without `paperwork` the notice and the agreement are
 * left for HR's lists.
 */
async function program(ctx: CommandContext, input: ProgramVacationInput, paperwork: boolean): Promise<ProgrammingResult> {
  const prepared = await prepare(ctx, { relationshipId: input.relationshipId, lotId: input.lotId, door: 'employer', choices: input, programmingId: null, ownHeld: 0, noticeOn: input.noticeOn ?? null });
  gate(ctx, prepared.review, input.exceptions ?? []);
  let row = await insertProgramming(ctx, { id: input.id ?? newId(), prepared, door: 'employer', state: 'awaiting_programming', choices: input, noticeOn: input.noticeOn ?? prepared.today, onBehalf: false });
  await recordExceptions(ctx, row, prepared.review, input.exceptions ?? []);
  await hold(ctx, row, prepared.review);
  row = await advance(ctx, row, prepared, paperwork);
  await audit(ctx, row, 'programmed');
  return resultOf(row);
}

/**
 * The demo's employer programming: the demo loader holds no Grant to pass the access check with,
 * nor the documents kernel's, so the authority is the loader's and the paperwork waits on HR's
 * lists. Everything else (the review, the gate with its exception reasons, the hold, the Absences,
 * the audit) is the command's. For `server/areas/time-off/pack-br/demo.ts` only.
 */
export async function seedVacationProgramming(ctx: CommandContext, input: ProgramVacationInput): Promise<ProgrammingResult> {
  validateChoices(input);
  return program(ctx, input, false);
}

// ---------------------------------------------------------------------------------------------
// Proposal door

/** The Request Type of a proposal: the line manager decides; a returned proposal is edited and submitted again. */
export const vacationProposalType = defineRequestType({
  key: 'time-off.vacation_proposal',
  labelKey: 'huvela.time_off_programming.request_types.vacation_proposal',
  subjectKind: programmingKind,
  facts: {
    legalEntityId: 'legal_entity',
    days: 'number',
    daysUntilStart: 'number',
    requestedBy: 'code',
    involvesWorkerChoice: 'boolean',
    afterDeadline: 'boolean',
  },
  defaultRoute: {
    stages: [{
      key: 'manager',
      label: 'huvela.time_off_programming.request_types.stages.manager',
      approvers: [{ kind: 'line_manager', level: 1 }],
      quorum: { kind: 'all' },
      due: { amount: 3, unit: 'business_days' },
    }],
    fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
  },
  link: subject => `/huvela/time-off/vacation/${subject.id}`,
  onResolved: async (ctx, resolution) => onProposalResolved(ctx, resolution),
});

async function openProposalCase(ctx: CommandContext, row: ProgrammingRow, review: StoredReview): Promise<ProgrammingRow> {
  const first = review.periods[0];
  const opened = await openCase(ctx, {
    requestType: vacationProposalType.key,
    subject: { kind: programmingKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId, relationshipId: row.relationshipId },
    revision: String(row.revision),
    facts: {
      legalEntityId: row.legalEntityId,
      days: placedDays(review.periods),
      daysUntilStart: first ? LocalDate.daysBetween(review.reviewedOn, first.startsOn) : 0,
      requestedBy: row.onBehalf ? 'manager' : 'self',
      involvesWorkerChoice: review.acceptances.length > 0,
      afterDeadline: review.periods.some(period => period.lateDays > 0),
    },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'route_not_coverable');
  return update(ctx, row, { state: 'pending', approvalCaseId: opened.caseId });
}

/**
 * Whether the actor proposes for themself or, as the line manager, for a report: both under the
 * area's own `huvela.time_off.request`, the self rule first.
 */
async function authorizeProposal(ctx: OperationContext, relationship: Pick<RelationshipFacts, 'id' | 'personId' | 'legalEntityId'>): Promise<boolean> {
  try {
    await authorizeAbout(ctx, { capability: REQUEST, relationship, selfOnly: true });
    return false;
  }
  catch (error) {
    if (!HuvelaError.is(error, 'no_access') && !HuvelaError.is(error, 'no_permission')) throw error;
    await authorizeAbout(ctx, { capability: REQUEST, relationship });
    return true;
  }
}

export const proposeVacation = defineCommand('time-off.proposeVacation', async (ctx, input: ProposeVacationInput): Promise<ProgrammingResult> => {
  validateChoices(input);
  const probe = await relationshipFacts(ctx, input.relationshipId, input.periods[0]!.startsOn);
  const onBehalf = await authorizeProposal(ctx, probe);
  const prepared = await prepare(ctx, { relationshipId: input.relationshipId, lotId: input.lotId, door: 'proposal', choices: input, programmingId: null, ownHeld: 0, noticeOn: null });
  const errors = errorChecks(prepared.review);
  if (errors.length > 0) throw refusedReview('review_errors', errors);
  let row = await insertProgramming(ctx, { id: input.id ?? newId(), prepared, door: 'proposal', state: 'draft', choices: input, noticeOn: null, onBehalf });
  if (input.submit !== false) {
    await hold(ctx, row, prepared.review);
    row = await openProposalCase(ctx, row, prepared.review);
  }
  await audit(ctx, row, input.submit === false ? 'drafted' : 'proposed');
  return resultOf(row);
});

/** Edits a draft or returned proposal and submits it as a new revision. */
export const submitVacationProposal = defineCommand('time-off.submitVacationProposal', async (ctx, input: ChoicesInput & { programmingId: Id }): Promise<ProgrammingResult> => {
  validateChoices(input);
  const row = await lockProgramming(ctx, input.programmingId);
  ctx.expectVersion(row.version);
  if (row.door !== 'proposal' || (row.state !== 'draft' && row.state !== 'returned')) throw refuse('domain_rule_violated', 'not_editable');
  await authorizeProposal(ctx, await relationshipFacts(ctx, row.relationshipId, input.periods[0]!.startsOn));
  if (!row.lotId) throw notFound('time_off_entitlement_lot');
  const prepared = await prepare(ctx, { relationshipId: row.relationshipId, lotId: row.lotId, door: 'proposal', choices: input, programmingId: row.id, ownHeld: 0, noticeOn: null });
  const errors = errorChecks(prepared.review);
  if (errors.length > 0) throw refusedReview('review_errors', errors);
  let updated = await update(ctx, row, {
    revision: row.revision + 1,
    review: prepared.review,
    soldDays: input.soldDays ?? 0,
    soldWithPeriod: input.soldWithPeriod ?? 1,
    soldRequestedOn: (input.soldDays ?? 0) > 0 ? input.soldRequestedOn ?? prepared.today : null,
    thirteenthAdvance: input.thirteenthAdvance ?? false,
    thirteenthElectionId: await electionFor(ctx, row.relationshipId, input),
    student: input.student ?? null,
    note: input.note?.trim() || null,
  });
  await writePeriods(ctx, updated, prepared.review);
  await hold(ctx, updated, prepared.review);
  updated = await openProposalCase(ctx, updated, prepared.review);
  await audit(ctx, updated, 'proposed');
  return resultOf(updated);
});

export const withdrawVacationProposal = defineCommand('time-off.withdrawVacationProposal', async (ctx, input: { programmingId: Id; reason?: string | null }): Promise<ProgrammingResult> => {
  const row = await lockProgramming(ctx, input.programmingId);
  ctx.expectVersion(row.version);
  if (row.door !== 'proposal' || !['draft', 'pending', 'returned', 'awaiting_programming'].includes(row.state)) throw refuse('domain_rule_violated', 'not_withdrawable');
  await authorizeProposal(ctx, await relationshipFacts(ctx, row.relationshipId, await todayFor(ctx, row.legalEntityId)));
  if (row.approvalCaseId && row.state === 'pending') await cancelCase(ctx, { caseId: row.approvalCaseId, reason: input.reason?.trim() || 'withdrawn' });
  await release(ctx, row.id);
  const updated = await update(ctx, row, { state: 'withdrawn', cancelReason: input.reason?.trim() || null });
  await audit(ctx, updated, 'withdrawn', input.reason ?? undefined);
  return resultOf(updated);
});

/**
 * The effect of a decided proposal, in the deciding transaction. Approved: the pack reviews it
 * again on today's facts; with nothing to decide it is confirmed (or asks the Acceptance),
 * otherwise it waits on HR's list. Rejected and returned: the days are let go or kept.
 */
export async function onProposalResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await lockProgramming(ctx, resolution.subject.id);
  if (String(row.revision) !== resolution.revision) return;
  if (resolution.state === 'returned') {
    await update(ctx, row, { state: 'returned' });
    await audit(ctx, row, 'returned');
    return;
  }
  if (resolution.state !== 'approved') {
    await release(ctx, row.id);
    const updated = await update(ctx, row, { state: resolution.state === 'rejected' ? 'rejected' : 'withdrawn' });
    await emit(ctx, { type: vacationProposalDecidedType, recipients: [{ personId: row.personId }], subject: programmingSubject(updated), params: { outcome: updated.state }, key: `vacation-decided:${row.id}:${row.revision}` });
    await audit(ctx, updated, updated.state);
    return;
  }
  const periods = await periodsOf(ctx, row.id);
  if (!row.lotId) {
    await update(ctx, row, { state: 'awaiting_programming' });
    return;
  }
  const prepared = await prepare(ctx, {
    relationshipId: row.relationshipId,
    lotId: row.lotId,
    door: 'proposal',
    choices: { periods, soldDays: row.soldDays, soldWithPeriod: row.soldWithPeriod, soldRequestedOn: row.soldRequestedOn, thirteenthAdvance: row.thirteenthAdvance, student: row.student },
    programmingId: row.id,
    ownHeld: heldDays(row, periods),
    noticeOn: null,
  });
  let updated = await update(ctx, row, { review: prepared.review });
  const open = errorChecks(prepared.review).length > 0 || pendingChecks(prepared.review).length > 0;
  updated = open || prepared.review.acceptances.length > 0 ? await update(ctx, updated, { state: 'awaiting_programming' }) : await advance(ctx, updated, prepared);
  await emit(ctx, { type: vacationProposalDecidedType, recipients: [{ personId: row.personId }], subject: programmingSubject(updated), params: { outcome: 'approved' }, key: `vacation-decided:${row.id}:${row.revision}` });
  await audit(ctx, updated, 'approved');
}

// ---------------------------------------------------------------------------------------------
// HR: exceptions and confirmation

export const recordProgrammingException = defineCommand('time-off.recordProgrammingException', async (ctx, input: { programmingId: Id; exceptions: readonly ExceptionDecision[] }): Promise<ProgrammingResult> => {
  const row = await lockProgramming(ctx, input.programmingId);
  ctx.expectVersion(row.version);
  await authorizeAbout(ctx, { capability: PROGRAM, relationship: anchorsOf(row) });
  if (!ctx.can(OVERRIDE)) throw refuse('domain_rule_violated', 'override_required');
  if (!row.review || !['awaiting_programming', 'awaiting_acceptance'].includes(row.state)) throw refuse('domain_rule_violated', 'not_awaiting_programming');
  await recordExceptions(ctx, row, row.review, input.exceptions);
  const updated = await update(ctx, row, {});
  await audit(ctx, updated, 'exception_recorded', input.exceptions.map(item => item.reason).join(' / '));
  return resultOf(updated);
});

/** HR confirms a programming waiting on its list: the pack reviews it again; recorded exceptions count. */
export const confirmProgramming = defineCommand('time-off.confirmProgramming', async (ctx, input: { programmingId: Id; noticeOn?: LocalDate | null; exceptions?: readonly ExceptionDecision[] }): Promise<ProgrammingResult> => {
  const row = await lockProgramming(ctx, input.programmingId);
  ctx.expectVersion(row.version);
  await authorizeAbout(ctx, { capability: PROGRAM, relationship: anchorsOf(row) });
  if (!['awaiting_programming', 'awaiting_acceptance'].includes(row.state)) throw refuse('domain_rule_violated', 'not_awaiting_programming');
  if (!row.lotId) throw refuse('domain_rule_violated', 'lot_unknown');
  const periods = await periodsOf(ctx, row.id);
  const noticeOn = input.noticeOn ?? row.noticeOn ?? null;
  const prepared = await prepare(ctx, {
    relationshipId: row.relationshipId,
    lotId: row.lotId,
    door: row.door,
    choices: { periods, soldDays: row.soldDays, soldWithPeriod: row.soldWithPeriod, soldRequestedOn: row.soldRequestedOn, thirteenthAdvance: row.thirteenthAdvance, student: row.student },
    programmingId: row.id,
    ownHeld: heldDays(row, periods),
    noticeOn,
  });
  const decisions = [...await recordedDecisions(ctx, row), ...(input.exceptions ?? [])];
  gate(ctx, prepared.review, decisions);
  let updated = await update(ctx, row, { review: prepared.review, noticeOn: noticeOn ?? prepared.today });
  await recordExceptions(ctx, updated, prepared.review, input.exceptions ?? []);
  updated = await advance(ctx, updated, prepared);
  await audit(ctx, updated, updated.state === 'confirmed' ? 'confirmed' : 'acceptance_asked');
  return resultOf(updated);
});

// ---------------------------------------------------------------------------------------------
// The worker's Acceptance

/**
 * Completes a programming once the worker has accepted the agreement to their choices (through the
 * documents kernel's Acceptance, which only the Person asked can give). Run by the worker's screen
 * right after the Acceptance; HR's `confirmProgramming` does the same when it finds it given.
 */
export const acceptVacationChoices = defineCommand('time-off.acceptVacationChoices', async (ctx, input: { programmingId: Id }): Promise<ProgrammingResult> => {
  const row = await lockProgramming(ctx, input.programmingId);
  if (row.state !== 'awaiting_acceptance' || !row.choicesAcceptanceId || !row.lotId) throw refuse('domain_rule_violated', 'not_awaiting_acceptance');
  await authorizeProposal(ctx, anchorsOf(row));
  const status = await acceptanceStatus(ctx, { requestId: row.choicesAcceptanceId });
  if (status.state !== 'accepted') throw refuse('domain_rule_violated', 'acceptance_missing');
  const periods = await periodsOf(ctx, row.id);
  const prepared = await prepare(ctx, {
    relationshipId: row.relationshipId,
    lotId: row.lotId,
    door: row.door,
    choices: { periods, soldDays: row.soldDays, soldWithPeriod: row.soldWithPeriod, soldRequestedOn: row.soldRequestedOn, thirteenthAdvance: row.thirteenthAdvance, student: row.student },
    programmingId: row.id,
    ownHeld: heldDays(row, periods),
    noticeOn: row.noticeOn,
  });
  // The facts may have moved since HR decided: a new error stops it, new exceptions go back to HR.
  const decisions = await recordedDecisions(ctx, row);
  const blocked = errorChecks(prepared.review).length > 0 || pendingChecks(prepared.review).some(issue => !decided(issue, decisions));
  const updated = blocked
    ? await update(ctx, row, { state: 'awaiting_programming', review: prepared.review })
    : await confirm(ctx, await update(ctx, row, { review: prepared.review }), prepared);
  await audit(ctx, updated, blocked ? 'acceptance_given' : 'confirmed');
  return resultOf(updated);
});

// ---------------------------------------------------------------------------------------------
// The notice and cancellation

/** HR issues the notice of a confirmed programming that has none yet. */
export const issueVacationNotice = defineCommand('time-off.issueVacationNotice', async (ctx, input: { programmingId: Id; noticeOn?: LocalDate | null }): Promise<ProgrammingResult> => {
  const row = await lockProgramming(ctx, input.programmingId);
  ctx.expectVersion(row.version);
  await authorizeAbout(ctx, { capability: PROGRAM, relationship: anchorsOf(row) });
  if (row.state !== 'confirmed' || row.noticeDocumentId) throw refuse('domain_rule_violated', 'notice_not_due');
  if (!canProduceDocuments(ctx)) throw refuse('domain_rule_violated', 'documents_permission');
  const today = await todayFor(ctx, row.legalEntityId);
  const rules = await vacationRulesFor(ctx, row.legalEntityId, today);
  if (!rules || !row.lotId) throw refuse('domain_rule_violated', 'regime_unsupported');
  const lot = await lotOf(ctx, { relationshipId: row.relationshipId, lotId: row.lotId, asOf: today });
  const periods = await periodsOf(ctx, row.id);
  const noticeOn = input.noticeOn ?? row.noticeOn ?? today;
  const facts = await documentFacts(ctx, { row, periods, acquisition: { from: lot.earnFrom, to: lot.earnTo }, choices: row.review?.acceptances ?? [], noticeOn });
  const notice = await issueNotice(ctx, rules, row, facts);
  const updated = await update(ctx, row, { noticeOn, noticeDocumentId: notice.documentId, noticeAcceptanceId: notice.acceptanceId });
  await audit(ctx, updated, 'notice_issued');
  return resultOf(updated);
});

/**
 * Cancels a programming before its first period starts: the Absences are cancelled (with their
 * reversals), the cash-out reversed and the reservation let go. A started vacation changes only
 * through the absences group (`interruptAbsence`, `changeAbsence`).
 */
/** Releases unconfirmed programming cut by an applied ending; confirmed absences have their own reaction. */
export async function releaseProgrammingAtTermination(ctx: CommandContext, relationshipId: Id, lastDay: LocalDate): Promise<void> {
  const programming = timeOffVacationProgramming;
  const rows = await ctx.tx.select().from(programming).where(and(eq(programming.organizationId, ctx.organization.id),
    eq(programming.relationshipId, relationshipId), inArray(programming.state, HOLDING_STATES.filter(state => state !== 'confirmed')),
  )).for('update');
  for (const row of rows) {
    if (!(await periodsOf(ctx, row.id)).some(period => period.endsOn > lastDay)) continue;
    const reason = 'relationship_terminated';
    await release(ctx, row.id);
    const updated = await update(ctx, row, { state: 'cancelled', cancelledAt: ctx.clock.now(), cancelReason: reason });
    if (row.approvalCaseId && row.state === 'pending') await cancelCase(ctx, { caseId: row.approvalCaseId, reason });
    await audit(ctx, updated, 'cancelled', reason);
  }
}

export const cancelProgramming = defineCommand('time-off.cancelProgramming', async (ctx, input: { programmingId: Id; reason: string }): Promise<ProgrammingResult> => {
  const row = await lockProgramming(ctx, input.programmingId);
  ctx.expectVersion(row.version);
  await authorizeAbout(ctx, { capability: PROGRAM, relationship: anchorsOf(row) });
  if (!input.reason.trim()) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (['rejected', 'withdrawn', 'cancelled'].includes(row.state)) throw refuse('domain_rule_violated', 'already_closed');
  const today = await todayFor(ctx, row.legalEntityId);
  const periods = await periodsOf(ctx, row.id);
  if (row.state === 'confirmed' && periods.some(period => LocalDate.compare(period.startsOn, today) <= 0)) throw refuse('domain_rule_violated', 'already_started');
  if (row.approvalCaseId && row.state === 'pending') await cancelCase(ctx, { caseId: row.approvalCaseId, reason: input.reason.trim() });
  for (const period of periods) if (period.absenceId) await cancelVacation(ctx, { relationshipId: row.relationshipId, absenceId: period.absenceId, reason: input.reason.trim() });
  if (row.state === 'confirmed' && row.soldDays > 0) await reverseCashOutOf(ctx, { relationshipId: row.relationshipId, programmingId: row.id, reason: input.reason.trim() });
  await release(ctx, row.id);
  const updated = await update(ctx, row, { state: 'cancelled', cancelledAt: ctx.clock.now(), cancelReason: input.reason.trim() });
  await scheduleRiskAlerts(ctx, { relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId });
  if (row.state === 'confirmed') {
    await publish(ctx, vacationCancelled, { subject: { kind: programmingKind, id: row.id }, legalEntityId: row.legalEntityId, data: { programmingId: row.id, relationshipId: row.relationshipId } });
    await emit(ctx, { type: vacationProgrammedType, recipients: [{ personId: row.personId }], subject: programmingSubject(updated), params: { startsOn: periods[0]?.startsOn ?? '', change: 'cancelled' }, key: `vacation-cancelled:${row.id}` });
  }
  await audit(ctx, updated, 'cancelled', input.reason.trim());
  return resultOf(updated);
});
