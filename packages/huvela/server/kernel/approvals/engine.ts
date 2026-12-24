/**
 * The machinery behind the commands (ADR 0007): activating a stage (resolve its seats, apply the
 * exclusions, fall back, block or record the sole-authority exception), computing a stage's
 * verdict, closing a case (the Request Type's `onResolved` runs here, in the same transaction),
 * restarting a round after a material amendment, and resolving the active steps again after a
 * management or Grant change. Nothing here is exported from the module's entry point.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { selectedDemoPersonaUser } from '../access';
import { type Calendar, calendarOfLegalEntity, calendarOfRelationship, deadline } from '../calendar';
import { packFor } from '../country';
import { HuvelaError } from '../errors';
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import { cancel, schedule } from '../scheduler';
import { LocalDate, TimeZone } from '../time';
import { type Candidate, type Outcome, type StagePlan, planStage, stageOutcome } from './domain/cases';
import { type ApproverRule, type ApproverRuleKind, type DueRule, type RouteDefinition, type StageDefinition, applicableStages } from './domain/routes';
import { approvalCaseKind, approvalsToday } from './kinds';
import { notifyAssigned, notifyOutcome } from './notices';
import { type CaseSubject, type RequestType, type Resolution, requestType } from './ports';
import { type ResolutionScope, candidatesOf, exclusionsOf } from './resolve';
import { type CaseState, approvalCase, approvalRouteVersion, approvalStep } from './schema';
import { caseExpiryWork, reminderWork, stageDueWork } from './work';

export type CaseRow = typeof approvalCase.$inferSelect;
export type StepRow = typeof approvalStep.$inferSelect;

/** The seat of the fallback holder (and of a sole-authority or blocked-stage reassignment), after any stage's own seats. */
export const FALLBACK_SEAT = 90;
/** The seat of the people escalation adds; an approval of theirs fills one seat still undecided. */
export const ESCALATION_SEAT = 91;

const DECIDED_STATES = ['approved', 'rejected', 'returned'] as const;

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: string | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.approvals.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `approvals: ${rule}`,
    details: field ? { rule: `approvals.${rule}`, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule: `approvals.${rule}` },
  });
}

export const notFound = () => new HuvelaError('not_found', { params: { subject: 'approval_case' }, message: 'approvals: no approval_case' });

/** The Host User acting, or the one a machine principal acts as. */
export const actorUserId = (ctx: OperationContext): string | null =>
  (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null);

export const approvalUserId = async (ctx: OperationContext): Promise<string | null> =>
  (await selectedDemoPersonaUser(ctx)) ?? actorUserId(ctx);

/** A case, locked for the command. */
export async function lockCase(ctx: CommandContext, id: Id): Promise<CaseRow> {
  const [row] = await ctx.tx.select().from(approvalCase)
    .where(and(eq(approvalCase.organizationId, ctx.organization.id), eq(approvalCase.id, id)))
    .for('update');
  if (!row) throw notFound();
  return row;
}

export async function findCase(ctx: OperationContext, id: Id): Promise<CaseRow | null> {
  const [row] = await ctx.tx.select().from(approvalCase).where(and(eq(approvalCase.organizationId, ctx.organization.id), eq(approvalCase.id, id)));
  return row ?? null;
}

/** The registered Request Type of a case. */
export function typeOf(row: CaseRow): RequestType {
  const type = requestType(row.requestType);
  if (!type) throw new HuvelaError('unsupported', { message: `approvals: Request Type ${row.requestType} is not registered` });
  return type;
}

export async function routeOf(ctx: OperationContext, row: CaseRow): Promise<RouteDefinition> {
  const [version] = await ctx.tx.select({ definition: approvalRouteVersion.definition }).from(approvalRouteVersion)
    .where(and(eq(approvalRouteVersion.organizationId, ctx.organization.id), eq(approvalRouteVersion.id, row.routeVersionId)));
  if (!version) throw new TypeError(`Approval case ${row.id} points at a missing route version`);
  return version.definition;
}

export const subjectOf = (row: CaseRow): CaseSubject => ({
  kind: row.subjectKind,
  id: row.subjectId,
  personId: row.personId,
  relationshipId: row.employmentRelationshipId,
  legalEntityId: row.legalEntityId,
});

export const requesterOf = (row: Pick<CaseRow, 'requesterPersonId' | 'requesterUserId'>): Candidate | null =>
  (row.requesterPersonId || row.requesterUserId ? { personId: row.requesterPersonId, userId: row.requesterUserId } : null);

export const scopeFor = (row: CaseRow, type: RequestType, on: LocalDate): ResolutionScope =>
  ({ requestType: type, subject: subjectOf(row), members: row.members, facts: row.facts, revision: row.revision, excludedPersons: row.excludedPersons, on });

/** The calendar of the case's subject (its relationship's place of work, else its Legal Entity), or `null` when it has neither. */
async function calendarFor(ctx: OperationContext, row: Pick<CaseRow, 'employmentRelationshipId' | 'members' | 'legalEntityId'>): Promise<Calendar | null> {
  const relationshipId = row.employmentRelationshipId ?? row.members?.[0] ?? null;
  try {
    if (relationshipId) return await calendarOfRelationship(ctx, { relationshipId, date: approvalsToday(ctx) });
    if (row.legalEntityId) return await calendarOfLegalEntity(ctx, { legalEntityId: row.legalEntityId });
  }
  catch (error) {
    if (HuvelaError.is(error)) return null;
    throw error;
  }
  return null;
}

/** The due day of a rule counted from `on`: business days on the subject's calendar, with the versions used. */
async function dueOf(ctx: OperationContext, calendar: Calendar | null, rule: DueRule | null | undefined, on: LocalDate): Promise<{ dueOn: LocalDate; basis: StepRow['dueBasis'] } | null> {
  if (!rule) return null;
  if (!calendar) return { dueOn: LocalDate.addDays(on, rule.amount), basis: null };
  const result = await deadline(ctx, { calendar, anchor: on, rule: { kind: 'relative', amount: rule.amount, unit: rule.unit, direction: 'after', dayKind: 'labour' } });
  if (result.status !== 'found') return null;
  return { dueOn: result.date, basis: { versions: result.versions, organizationDays: result.organizationDays as Id[] } };
}

/** Who decides a stage of a case today. */
export async function planOf(ctx: OperationContext, row: CaseRow, route: RouteDefinition, stage: StageDefinition): Promise<StagePlan> {
  const type = typeOf(row);
  const scope = scopeFor(row, type, approvalsToday(ctx));
  const requester = requesterOf(row);
  const exclusions = await exclusionsOf(ctx, scope, requester);
  const seats: Candidate[][] = [];
  for (const rule of stage.approvers) seats.push(await candidatesOf(ctx, rule, scope));
  const fallback = await candidatesOf(ctx, route.fallback, scope);
  return planStage({
    quorum: stage.quorum,
    seats,
    fallback,
    exclusions,
    requester,
    soleAuthority: type.soleAuthority !== false,
    packRequired: Boolean(stage.requiredBy),
  });
}

export interface PlannedStep {
  readonly seat: number;
  readonly rule: ApproverRule;
  readonly kind: StepRow['kind'];
  readonly candidate: Candidate;
}

/** The steps a plan asks for. */
export function stepsOfPlan(plan: StagePlan, stage: StageDefinition, route: RouteDefinition): PlannedStep[] {
  switch (plan.kind) {
    case 'seats':
      return plan.seats.flatMap((seat, index) => seat.map(candidate => ({ seat: index, rule: stage.approvers[index]!, kind: 'approver' as const, candidate })));
    case 'fallback':
      return plan.candidates.map(candidate => ({ seat: FALLBACK_SEAT, rule: route.fallback, kind: 'fallback' as const, candidate }));
    case 'sole_authority':
      return [{ seat: FALLBACK_SEAT, rule: route.fallback, kind: 'sole_authority', candidate: plan.candidate }];
    case 'blocked':
      return [];
  }
}

/** Inserts steps of the active stage and tells each approver. */
export async function insertSteps(ctx: CommandContext, row: CaseRow, stage: { index: number; key: string }, planned: readonly PlannedStep[], due: { dueOn: LocalDate; basis: StepRow['dueBasis'] } | null): Promise<StepRow[]> {
  if (planned.length === 0) return [];
  const now = ctx.clock.now();
  const inserted = await ctx.tx.insert(approvalStep).values(planned.map(item => ({
    organizationId: ctx.organization.id,
    caseId: row.id,
    round: row.round,
    stageIndex: stage.index,
    stageKey: stage.key,
    seat: item.seat,
    rule: item.rule,
    kind: item.kind,
    approverPersonId: item.candidate.personId,
    approverUserId: item.candidate.userId,
    state: 'pending' as const,
    activatedAt: now,
    dueOn: due?.dueOn ?? null,
    dueBasis: due?.basis ?? null,
  }))).returning();
  for (const step of inserted) {
    await notifyAssigned(ctx, row.id, [{ personId: step.approverPersonId, userId: step.approverUserId }], `step:${step.id}`);
  }
  return inserted;
}

const workKey = (row: Pick<CaseRow, 'id' | 'round'>, stageIndex: number) => `${row.id}:${row.round}:${stageIndex}`;

/** Cancels the due work of a stage. */
async function cancelStageWork(ctx: CommandContext, row: CaseRow, route: RouteDefinition, stageIndex: number | null): Promise<void> {
  if (stageIndex === null) return;
  const stage = route.stages[stageIndex];
  if (!stage) return;
  if (stage.due) await cancel(ctx, stageDueWork, { key: workKey(row, stageIndex) });
  for (const day of stage.reminders ?? []) await cancel(ctx, reminderWork, { key: `${workKey(row, stageIndex)}:${day}` });
}

/** Changes a case and raises its version. */
export async function update(ctx: CommandContext, row: CaseRow, set: Partial<typeof approvalCase.$inferInsert>): Promise<CaseRow> {
  const [updated] = await ctx.tx.update(approvalCase)
    .set({ ...set, version: sql`${approvalCase.version} + 1` })
    .where(and(eq(approvalCase.organizationId, ctx.organization.id), eq(approvalCase.id, row.id)))
    .returning();
  return updated!;
}

/** Settles the pending steps of a case's current round (or of one stage of it). */
export async function settlePending(ctx: CommandContext, row: CaseRow, state: StepRow['state'], stageIndex: number | null = null): Promise<void> {
  await ctx.tx.update(approvalStep)
    .set({ state, settledAt: ctx.clock.now() })
    .where(and(
      eq(approvalStep.organizationId, ctx.organization.id),
      eq(approvalStep.caseId, row.id),
      eq(approvalStep.round, row.round),
      eq(approvalStep.state, 'pending'),
      ...(stageIndex === null ? [] : [eq(approvalStep.stageIndex, stageIndex)]),
    ));
}

/** The pack whose required stages apply to the case, when the route has any. */
function packOf(route: RouteDefinition, calendar: Calendar | null): string | null {
  if (!route.stages.some(stage => stage.requiredBy) || !calendar) return null;
  return packFor({ country: calendar.legalEntity.country }).code;
}

/**
 * The stages of a route that apply to a subject and its facts (their conditions hold, and a stage a
 * Country Pack requires applies under that pack only), for a preview before any case exists.
 */
export async function stagesThatApply(
  ctx: OperationContext,
  route: RouteDefinition,
  subject: { relationshipId: Id | null; legalEntityId: Id | null; facts: CaseRow['facts'] },
): Promise<{ index: number; stage: StageDefinition }[]> {
  const calendar = await calendarFor(ctx, { employmentRelationshipId: subject.relationshipId, members: null, legalEntityId: subject.legalEntityId });
  return applicableStages(route, { facts: subject.facts, pack: packOf(route, calendar) });
}

/**
 * Activates the next stage that applies after `afterIndex` (the first when `null`); with none left
 * the case is approved. Returns the case as it is now.
 */
export async function activateFrom(ctx: CommandContext, row: CaseRow, afterIndex: number | null): Promise<CaseRow> {
  const route = await routeOf(ctx, row);
  const calendar = await calendarFor(ctx, row);
  const stages = applicableStages(route, { facts: row.facts, pack: packOf(route, calendar) });
  const next = stages.find(item => afterIndex === null || item.index > afterIndex);
  if (!next) return closeCase(ctx, row, 'approved');
  const plan = await planOf(ctx, row, route, next.stage);
  const today = approvalsToday(ctx);
  const due = await dueOf(ctx, calendar, next.stage.due, today);
  await insertSteps(ctx, row, { index: next.index, key: next.stage.key }, stepsOfPlan(plan, next.stage, route), due);
  const updated = await update(ctx, row, { stageIndex: next.index, blocked: plan.kind === 'blocked' });
  const zone = calendar?.timeZone ?? TimeZone.utc;
  const subject = { kind: approvalCaseKind, id: row.id };
  const payload = { caseId: row.id, round: row.round, stageIndex: next.index };
  if (due && next.stage.escalation) {
    await schedule(ctx, stageDueWork, { subject, key: workKey(row, next.index), due: { date: LocalDate.addDays(due.dueOn, 1), timeZone: zone }, payload });
  }
  for (const day of next.stage.reminders ?? []) {
    await schedule(ctx, reminderWork, { subject, key: `${workKey(row, next.index)}:${day}`, due: { date: LocalDate.addDays(today, day), timeZone: zone }, payload: { ...payload, day } });
  }
  return updated;
}

/** Schedules the expiry of a case from its route, if the route has one, and stores the day. */
export async function scheduleExpiry(ctx: CommandContext, row: CaseRow): Promise<CaseRow> {
  const route = await routeOf(ctx, row);
  if (!route.expiry) return row;
  const calendar = await calendarFor(ctx, row);
  const due = await dueOf(ctx, calendar, route.expiry, approvalsToday(ctx));
  if (!due) return row;
  await schedule(ctx, caseExpiryWork, {
    subject: { kind: approvalCaseKind, id: row.id },
    key: `${row.id}:${row.round}`,
    due: { date: LocalDate.addDays(due.dueOn, 1), timeZone: calendar?.timeZone ?? TimeZone.utc },
    payload: { caseId: row.id, round: row.round },
  });
  return update(ctx, row, { expiresOn: due.dueOn });
}

/**
 * Closes a case (or returns it to the requester): settles its pending steps and due work, runs the
 * Request Type's `onResolved` in this transaction and tells the requester.
 */
export async function closeCase(ctx: CommandContext, row: CaseRow, state: Exclude<CaseState, 'pending'>): Promise<CaseRow> {
  const route = await routeOf(ctx, row);
  await cancelStageWork(ctx, row, route, row.stageIndex);
  if (route.expiry && state !== 'returned') await cancel(ctx, caseExpiryWork, { key: `${row.id}:${row.round}` });
  const undecided = state === 'withdrawn' || state === 'cancelled' || state === 'expired';
  await settlePending(ctx, row, undecided ? 'withdrawn' : 'not_needed');
  const updated = await update(ctx, row, {
    state,
    stageIndex: null,
    blocked: false,
    resolvedAt: state === 'returned' ? null : ctx.clock.now(),
  });
  const resolution: Resolution = {
    caseId: row.id,
    requestType: row.requestType,
    subject: subjectOf(row),
    members: row.members,
    revision: row.revision,
    facts: row.facts,
    state,
  };
  await typeOf(row).onResolved(ctx, resolution);
  if (state !== 'withdrawn' && state !== 'cancelled') {
    await notifyOutcome(ctx, row.id, { personId: row.requesterPersonId, userId: row.requesterUserId }, `outcome:${row.id}:${row.round}:${state}`);
  }
  return updated;
}

/** The steps of a stage of the case's current round. */
export async function stageSteps(ctx: OperationContext, row: CaseRow, stageIndex: number): Promise<StepRow[]> {
  return ctx.tx.select().from(approvalStep)
    .where(and(
      eq(approvalStep.organizationId, ctx.organization.id),
      eq(approvalStep.caseId, row.id),
      eq(approvalStep.round, row.round),
      eq(approvalStep.stageIndex, stageIndex),
    ))
    .orderBy(asc(approvalStep.seat), asc(approvalStep.createdAt));
}

const isFallbackStage = (steps: readonly StepRow[]) => steps.some(step => step.seat === FALLBACK_SEAT && step.state !== 'removed');

/** A stage's verdict from its steps: escalation approvals fill seats still undecided; a fallback stage needs one approval. */
export function verdictOf(stage: StageDefinition, steps: readonly StepRow[]): Outcome | 'pending' {
  const decided = steps.filter((step): step is StepRow & { state: Outcome } => (DECIDED_STATES as readonly string[]).includes(step.state));
  if (isFallbackStage(steps)) return stageOutcome({ kind: 'any' }, 1, decided.map(step => ({ seat: 0, outcome: step.state })));
  const decisions = decided.filter(step => step.seat !== ESCALATION_SEAT).map(step => ({ seat: step.seat, outcome: step.state }));
  const approvedSeats = new Set(decisions.filter(item => item.outcome === 'approved').map(item => item.seat));
  for (const step of decided.filter(item => item.seat === ESCALATION_SEAT)) {
    if (step.state !== 'approved') {
      decisions.push({ seat: ESCALATION_SEAT, outcome: step.state });
      continue;
    }
    const open = stage.approvers.findIndex((_rule, seat) => !approvedSeats.has(seat));
    if (open === -1) continue;
    approvedSeats.add(open);
    decisions.push({ seat: open, outcome: 'approved' });
  }
  return stageOutcome(stage.quorum, stage.approvers.length, decisions);
}

/** After a decision: settles the seat, and moves the case on when the stage has its verdict. */
export async function advance(ctx: CommandContext, row: CaseRow, decidedSeat: number): Promise<CaseRow> {
  if (row.stageIndex === null) return row;
  const route = await routeOf(ctx, row);
  const stage = route.stages[row.stageIndex]!;
  const steps = await stageSteps(ctx, row, row.stageIndex);
  const verdict = verdictOf(stage, steps);
  if (verdict === 'pending') {
    if (decidedSeat !== ESCALATION_SEAT && decidedSeat !== FALLBACK_SEAT) {
      await ctx.tx.update(approvalStep).set({ state: 'not_needed', settledAt: ctx.clock.now() }).where(and(
        eq(approvalStep.organizationId, ctx.organization.id),
        eq(approvalStep.caseId, row.id),
        eq(approvalStep.round, row.round),
        eq(approvalStep.stageIndex, row.stageIndex),
        eq(approvalStep.seat, decidedSeat),
        eq(approvalStep.state, 'pending'),
      ));
    }
    return row;
  }
  if (verdict !== 'approved') return closeCase(ctx, row, verdict);
  await cancelStageWork(ctx, row, route, row.stageIndex);
  await settlePending(ctx, row, 'not_needed', row.stageIndex);
  return activateFrom(ctx, row, row.stageIndex);
}

/** Starts a new round after a material amendment: open steps are superseded, decisions stay as they were, the route starts again. */
export async function restart(ctx: CommandContext, row: CaseRow, next: { revision: string; facts: CaseRow['facts']; members: CaseRow['members']; excludedPersons: CaseRow['excludedPersons'] }): Promise<CaseRow> {
  const route = await routeOf(ctx, row);
  await cancelStageWork(ctx, row, route, row.stageIndex);
  if (route.expiry) await cancel(ctx, caseExpiryWork, { key: `${row.id}:${row.round}` });
  await settlePending(ctx, row, 'superseded');
  const updated = await update(ctx, row, {
    revision: next.revision,
    facts: next.facts,
    members: next.members,
    excludedPersons: next.excludedPersons,
    round: row.round + 1,
    state: 'pending',
    stageIndex: null,
    blocked: false,
    resolvedAt: null,
    expiresOn: null,
  });
  return scheduleExpiry(ctx, await activateFrom(ctx, updated, null));
}

const sameCandidate = (step: StepRow, candidate: Candidate) =>
  (step.approverPersonId !== null && step.approverPersonId === candidate.personId)
  || (step.approverUserId !== null && step.approverUserId === candidate.userId);

/** Whether the person a step names is still among the people its rule resolves to today. */
export async function stillAuthorized(ctx: OperationContext, row: CaseRow, step: StepRow): Promise<boolean> {
  if (step.kind === 'reassigned' || step.kind === 'sole_authority') return true;
  const candidates = await candidatesOf(ctx, step.rule, scopeFor(row, typeOf(row), approvalsToday(ctx)));
  return candidates.some(candidate => sameCandidate(step, candidate));
}

/**
 * Resolves the active stage of an open case again, today, when it has a seat whose rule is of one
 * of `kinds` (or when it is blocked): steps whose person no longer resolves are removed, people who
 * now resolve get steps and are told. Seats already approved, escalation and reassigned steps stay.
 * Returns whether anything changed.
 */
export async function reresolveCase(ctx: CommandContext, row: CaseRow, kinds: readonly ApproverRuleKind[]): Promise<boolean> {
  if (row.state !== 'pending' || row.stageIndex === null) return false;
  const route = await routeOf(ctx, row);
  const stage = route.stages[row.stageIndex]!;
  const affected = row.blocked || [...stage.approvers, route.fallback].some(rule => kinds.includes(rule.kind));
  if (!affected) return false;
  const steps = await stageSteps(ctx, row, row.stageIndex);
  const kept = steps.filter(step => step.state !== 'removed' && step.state !== 'superseded');
  const approvedSeats = new Set(kept.filter(step => step.state === 'approved').map(step => step.seat));
  const reassignedSeats = new Set(kept.filter(step => step.state === 'pending' && step.kind === 'reassigned').map(step => step.seat));
  const plan = await planOf(ctx, row, route, stage);
  let desired = stepsOfPlan(plan, stage, route).filter(item => !approvedSeats.has(item.seat) && !reassignedSeats.has(item.seat));
  let current = kept.filter(step => step.state === 'pending' && (step.kind === 'approver' || step.kind === 'fallback' || step.kind === 'sole_authority'));
  // While the stage keeps its shape (its own seats, or the fallback holder), only seats whose rule the change concerns move.
  const modeNow = current.some(step => step.seat === FALLBACK_SEAT) ? 'fallback' : current.length > 0 ? 'seats' : 'none';
  const modeNext = plan.kind === 'seats' ? 'seats' : plan.kind === 'blocked' ? 'none' : 'fallback';
  if (modeNow === modeNext) {
    const concerned = (seat: number) => kinds.includes((seat === FALLBACK_SEAT ? route.fallback : stage.approvers[seat] ?? route.fallback).kind);
    desired = desired.filter(item => concerned(item.seat));
    current = current.filter(step => concerned(step.seat));
  }
  const removed = current.filter(step => !desired.some(item => item.seat === step.seat && item.kind === step.kind && sameCandidate(step, item.candidate)));
  const added = desired.filter(item => !current.some(step => item.seat === step.seat && item.kind === step.kind && sameCandidate(step, item.candidate)));
  if (removed.length === 0 && added.length === 0 && row.blocked === (plan.kind === 'blocked')) return false;
  if (removed.length > 0) {
    await ctx.tx.update(approvalStep).set({ state: 'removed', settledAt: ctx.clock.now() })
      .where(and(eq(approvalStep.organizationId, ctx.organization.id), inArray(approvalStep.id, removed.map(step => step.id))));
  }
  const due = current[0] ? { dueOn: current[0].dueOn, basis: current[0].dueBasis } : null;
  await insertSteps(ctx, row, { index: row.stageIndex, key: stage.key }, added, due?.dueOn ? { dueOn: due.dueOn, basis: due.basis } : null);
  const stillPending = kept.some(step => step.state === 'pending' && !removed.includes(step)) || added.length > 0;
  await update(ctx, row, { blocked: !stillPending });
  return true;
}
