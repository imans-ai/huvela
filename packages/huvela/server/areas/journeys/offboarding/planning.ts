/**
 * Planning and deciding an ending (ADR 0082).
 *
 * - `planOffboarding(ctx, { caseId, givenAt?, regime?, requestedLastDay?, … })`: the pack's plan
 *   for the notice declared becomes a Notice Record revision, and in the same command the
 *   termination Movement is drafted in `people` (`proposeTermination`) on the plan's termination
 *   date, with the case as its origin. The offboarding Journey opens with the plan's Reference
 *   Dates: `proposed` (hidden) while the case is undisclosed.
 * - `reviseOffboardingPlan`: a new revision. While `planning` the draft is replaced; once submitted,
 *   a change of Modality or regime restarts the route (the termination is withdrawn and the case
 *   goes back to `planning`), while new dates under an authority only move the Journey (the
 *   authority covers the Modality, the reason and the regime; the dates follow at the
 *   Communication). A resignation awaiting approval restarts on any change.
 * - `submitForDecision`: with a current Dismissal Assessment, the termination is drafted again with
 *   its outcome as `protection` and submitted; an employer's dismissal asks its Approval Case to
 *   authorise it (`people.movement_case`), applied only at the Communication.
 * - `settle`: the case follows its termination (`authorized` or applied: `decided`; `rejected`;
 *   withdrawn, stale or expired: back to `planning`), from the commands and the people events.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { type EndingState, type MovementFinding, TERMINATION_MODALITIES, type TerminationModality, endingStates, proposeTermination, submitMovement, withdrawMovement } from '../../people';
import { cancelRun, findJourney, moveDates, startJourney } from '../engine/journeys';
import { isCurrent, latestAssessment, protectionOf } from './assessment';
import { type CaseChanged, type CaseRow, auditSubject, caseChanged, caseForHr, findCase, unwind, updateCase } from './cases';
import { type CaseState, REDUCED_HOURS_OPTIONS, REGIMES, type ReducedHoursOption, type Regime, appliedAtCommunication } from './domain/model';
import type { PlanDeadline, PlanWarning } from './domain/plan';
import { ORIGIN_AREA, refuse } from './kinds';
import { type NoticeRow, latestNotice, referenceDatesOf, writeNotice } from './notice';
import { journeysOffboardingCase } from './schema';

export interface PlanInput {
  readonly caseId: Id;
  /** When notice is (to be) given; by default now, or the request's own instant for a resignation. */
  readonly givenAt?: Instant | null;
  readonly regime?: Regime | null;
  /** The last day HR asks for; the plan's own otherwise. */
  readonly requestedLastDay?: LocalDate | null;
  readonly reducedHoursOption?: ReducedHoursOption | null;
  /** The day the leaver agreed the team may be told (a resignation). */
  readonly announceFrom?: LocalDate | null;
}

export interface ReviseInput extends PlanInput {
  /** A new Modality restarts the route. */
  readonly modality?: TerminationModality | null;
}

export interface PlanView extends CaseChanged {
  readonly revision: number;
  readonly lastDayWorked: LocalDate;
  readonly terminationDate: LocalDate;
  readonly projectedEnd: LocalDate | null;
  readonly baseDays: number;
  readonly warnings: readonly PlanWarning[];
  readonly deadlines: readonly PlanDeadline[];
  readonly movementId: Id | null;
  /** The termination draft's findings in `people` (a guard that still refuses it among them). */
  readonly findings: readonly MovementFinding[];
}

function checkDeclared(input: PlanInput): { givenAt: Instant | null; regime: Regime | null; requestedLastDay: LocalDate | null; reducedHoursOption: ReducedHoursOption | null; announceFrom: LocalDate | null } {
  if (input.regime != null && !(REGIMES as readonly string[]).includes(input.regime)) throw refuse('invalid_input', 'unknown_regime', ['regime']);
  if (input.reducedHoursOption != null && !(REDUCED_HOURS_OPTIONS as readonly string[]).includes(input.reducedHoursOption)) throw refuse('invalid_input', 'unknown_reduced_hours', ['reducedHoursOption']);
  if (input.requestedLastDay != null && !LocalDate.is(input.requestedLastDay)) throw refuse('invalid_input', 'date', ['requestedLastDay']);
  if (input.announceFrom != null && !LocalDate.is(input.announceFrom)) throw refuse('invalid_input', 'date', ['announceFrom']);
  if (input.givenAt != null && !Instant.is(input.givenAt)) throw refuse('invalid_input', 'instant', ['givenAt']);
  return {
    givenAt: input.givenAt ?? null,
    regime: input.regime ?? null,
    requestedLastDay: input.requestedLastDay ?? null,
    reducedHoursOption: input.reducedHoursOption ?? null,
    announceFrom: input.announceFrom ?? null,
  };
}

/** The termination's state in `people`, if the case has one. */
export async function movementStateOf(ctx: OperationContext, row: Pick<CaseRow, 'movementId'>): Promise<EndingState | null> {
  if (!row.movementId) return null;
  return (await endingStates(ctx, { movementIds: [row.movementId] })).get(row.movementId) ?? null;
}

/** Drafts the termination on a revision's termination date, replacing the case's previous draft. */
async function draftTermination(ctx: CommandContext, row: CaseRow, notice: NoticeRow): Promise<{ movementId: Id; findings: readonly MovementFinding[] }> {
  const current = await movementStateOf(ctx, row);
  if (current?.state === 'draft' || current?.state === 'stale') await withdrawMovement(ctx, { movementId: current.movementId, reason: 'Replaced by a new plan of the Offboarding Case' });
  const drafted = await proposeTermination(ctx, {
    relationshipId: row.relationshipId,
    lastDay: notice.terminationDate,
    reasonCode: row.reasonCode,
    modality: row.modality,
    initiator: row.initiator,
    protection: await protectionOf(ctx, row),
    origin: { area: ORIGIN_AREA, ref: row.id },
  });
  return { movementId: drafted.movementId, findings: drafted.findings };
}

/** Opens the offboarding Journey with the revision's dates, or moves the one the case has. */
export async function followDates(ctx: CommandContext, row: CaseRow, notice: NoticeRow, communicatedOn: LocalDate | null): Promise<Id | null> {
  const dates = referenceDatesOf(notice, communicatedOn);
  if (row.journeyId) {
    const journey = await findJourney(ctx, row.journeyId, { lock: true });
    // Only the dates the Journey was opened with move; one the plan no longer gives stays as it was.
    const changes = Object.fromEntries(Object.entries(dates).filter(([name, value]) => journey.referenceDates[name] !== undefined && journey.referenceDates[name] !== value));
    if ((journey.state === 'proposed' || journey.state === 'open') && Object.keys(changes).length > 0) await moveDates(ctx, journey, changes, `Notice Record revision ${notice.revision}`);
    return row.journeyId;
  }
  try {
    const opened = await startJourney(ctx, { kind: 'offboarding', relationshipId: row.relationshipId, trigger: { kind: 'offboarding_case', ref: row.id }, referenceDates: dates, proposed: !row.disclosed });
    return opened.journeyId;
  }
  catch (error) {
    if (HuvelaError.is(error, 'domain_rule_violated') && (error.toJSON().details as { rule?: string } | undefined)?.rule === 'nothing_to_do') return null;
    throw error;
  }
}

const planView = (row: CaseRow, notice: NoticeRow, findings: readonly MovementFinding[]): PlanView => ({
  ...caseChanged(row),
  revision: notice.revision,
  lastDayWorked: notice.lastDayWorked,
  terminationDate: notice.terminationDate,
  projectedEnd: notice.projectedEnd,
  baseDays: notice.baseDays,
  warnings: notice.warnings,
  deadlines: notice.deadlines,
  movementId: row.movementId,
  findings,
});

/** Writes a revision, redrafts the termination and moves the Journey, for a case in `planning`. */
async function replan(ctx: CommandContext, row: CaseRow, declared: ReturnType<typeof checkDeclared>): Promise<PlanView> {
  const previous = await latestNotice(ctx, row.id);
  const regime = declared.regime ?? row.regime;
  const givenAt = declared.givenAt ?? previous?.givenAt ?? (row.initiator === 'worker' && row.requestedAt ? row.requestedAt : ctx.clock.now());
  const requestedLastDay = declared.requestedLastDay ?? row.proposedLastDay;
  const notice = await writeNotice(ctx, { ...row, regime }, {
    givenAt,
    communicated: false,
    regime,
    requestedLastDay,
    reducedHoursOption: declared.reducedHoursOption ?? previous?.reducedHoursOption ?? null,
  });
  const withRevision = { ...row, regime, noticeRevision: notice.revision };
  const drafted = await draftTermination(ctx, withRevision, notice);
  const journeyId = await followDates(ctx, withRevision, notice, null);
  const after = await updateCase(ctx, row, {
    regime,
    noticeRevision: notice.revision,
    movementId: drafted.movementId,
    journeyId,
    proposedLastDay: requestedLastDay,
    ...(declared.announceFrom ? { announceFrom: declared.announceFrom } : {}),
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.planned',
    subject: auditSubject(row),
    changes: [{ table: journeysOffboardingCase, id: row.id, fields: [journeysOffboardingCase.noticeRevision, journeysOffboardingCase.movementId, journeysOffboardingCase.regime] }],
  });
  return planView(after, notice, drafted.findings);
}

/** HR plans a case in `planning`: a Notice Record revision and the termination draft, in one command. Send the case's version. */
export const planOffboarding = defineCommand('journeys.planOffboarding', async (ctx, input: PlanInput): Promise<PlanView> => {
  const row = await caseForHr(ctx, input.caseId);
  ctx.expectVersion(row.version);
  const declared = checkDeclared(input);
  if (row.state !== 'planning') throw refuse('domain_rule_violated', 'case_not_planning', null, { state: row.state });
  return replan(ctx, row, declared);
});

/**
 * HR revises the plan. In `planning`, as `planOffboarding`. Once submitted: a new Modality or
 * regime (and any change of a resignation awaiting approval) withdraws the termination and puts the
 * case back into `planning` with the new plan; new dates under an authority are a new revision and
 * move the Journey, the authority unchanged. Refused after the Communication, and once a
 * termination applied at approval stands (it is withdrawn or cancelled instead). Send the case's
 * version.
 */
export const reviseOffboardingPlan = defineCommand('journeys.reviseOffboardingPlan', async (ctx, input: ReviseInput): Promise<PlanView> => {
  let row = await caseForHr(ctx, input.caseId);
  ctx.expectVersion(row.version);
  const declared = checkDeclared(input);
  if (input.modality != null && !(TERMINATION_MODALITIES as readonly string[]).includes(input.modality)) throw refuse('invalid_input', 'unknown_modality', ['modality']);
  row = await settle(ctx, row);
  if (row.state === 'communicated' || row.state === 'closed') throw refuse('domain_rule_violated', 'plan_communicated');
  if (row.state === 'requested' || row.state === 'withdrawn' || row.state === 'rejected') throw refuse('domain_rule_violated', 'case_not_planning', null, { state: row.state });
  const modality = input.modality ?? row.modality;
  if (row.state === 'planning') return replan(ctx, modality === row.modality ? row : await updateCase(ctx, row, { modality }), declared);

  const movement = await movementStateOf(ctx, row);
  const restart = modality !== row.modality || (declared.regime !== null && declared.regime !== row.regime) || !appliedAtCommunication(row.modality);
  if (restart) {
    if (row.state === 'decided' && movement?.state === 'applied') throw refuse('domain_rule_violated', 'plan_applied');
    await unwind(ctx, { ...row, journeyId: null }, 'The plan changed: the ending is decided again');
    const back = await updateCase(ctx, row, { state: 'planning', modality, movementId: null, submittedAt: null });
    await recordAuditEvent(ctx, {
      action: 'journeys.offboarding.restarted',
      subject: auditSubject(row),
      changes: [{ table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: row.state, to: 'planning' }] }],
    });
    return replan(ctx, back, declared);
  }
  const previous = await latestNotice(ctx, row.id);
  const requestedLastDay = declared.requestedLastDay ?? row.proposedLastDay;
  const notice = await writeNotice(ctx, row, {
    givenAt: declared.givenAt ?? previous?.givenAt ?? ctx.clock.now(),
    communicated: false,
    regime: row.regime,
    requestedLastDay,
    reducedHoursOption: declared.reducedHoursOption ?? previous?.reducedHoursOption ?? null,
  });
  const journeyId = await followDates(ctx, { ...row, noticeRevision: notice.revision }, notice, null);
  const after = await updateCase(ctx, row, {
    noticeRevision: notice.revision,
    journeyId,
    proposedLastDay: requestedLastDay,
    ...(declared.announceFrom ? { announceFrom: declared.announceFrom } : {}),
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.planned',
    subject: auditSubject(row),
    changes: [{ table: journeysOffboardingCase, id: row.id, fields: [journeysOffboardingCase.noticeRevision] }],
  });
  return planView(after, notice, []);
});

/**
 * HR submits the planned termination for decision: its Dismissal Assessment must be current. The
 * draft is written again with the assessment's outcome as `protection`, then submitted; an
 * employer's dismissal is authorised by its Approval Case and applied only at the Communication.
 * Send the case's version.
 */
export const submitForDecision = defineCommand('journeys.submitOffboarding', async (ctx, input: { caseId: Id }): Promise<CaseChanged> => {
  const row = await caseForHr(ctx, input.caseId);
  ctx.expectVersion(row.version);
  if (row.state !== 'planning') throw refuse('domain_rule_violated', 'case_not_planning', null, { state: row.state });
  const notice = await latestNotice(ctx, row.id);
  if (!notice) throw refuse('domain_rule_violated', 'plan_required');
  if (!isCurrent(row, await latestAssessment(ctx, row.id))) throw refuse('domain_rule_violated', 'assessment_not_current');
  const drafted = await draftTermination(ctx, row, notice);
  const submitted = await submitMovement(ctx, {
    movementId: drafted.movementId,
    authorizeOnApproval: appliedAtCommunication(row.modality) ? { noticeRegime: row.regime } : null,
  });
  const after = await updateCase(ctx, row, { state: 'deciding', movementId: drafted.movementId, submittedAt: ctx.clock.now() });
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.submitted',
    subject: auditSubject(row),
    changes: [{ table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: 'planning', to: 'deciding' }, journeysOffboardingCase.movementId] }],
  });
  return caseChanged(submitted.state === 'pending' ? after : await settle(ctx, after));
});

/** The state a case in decision has for its termination's state in `people`. */
export function decidedState(state: CaseState, movement: EndingState | null): CaseState {
  if (state !== 'deciding' && state !== 'decided') return state;
  if (!movement) return 'planning';
  switch (movement.state) {
    case 'authorized':
    case 'applied':
      return 'decided';
    case 'rejected':
      return 'rejected';
    case 'withdrawn':
    case 'stale':
    case 'cancelled':
      return 'planning';
    default:
      return 'deciding';
  }
}

/** Moves a case in decision to what its termination says, audited; idempotent. */
export async function settle(ctx: CommandContext, row: CaseRow): Promise<CaseRow> {
  const movement = await movementStateOf(ctx, row);
  const next = decidedState(row.state, movement);
  if (next === row.state) return row;
  const after = await updateCase(ctx, row, { state: next, ...(next === 'planning' ? { movementId: null, submittedAt: null } : {}) });
  await recordAuditEvent(ctx, {
    action: next === 'decided' ? 'journeys.offboarding.decided' : next === 'rejected' ? 'journeys.offboarding.rejected' : 'journeys.offboarding.returned',
    subject: auditSubject(row),
    changes: [{ table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: row.state, to: next }] }],
  });
  if (next === 'rejected' && row.journeyId) {
    const journey = await findJourney(ctx, row.journeyId, { lock: true });
    if (journey.state === 'proposed' || journey.state === 'open') await cancelRun(ctx, journey, 'The ending was not approved');
  }
  return after;
}

/** A termination of a case moved in `people` (applied, its authority ended): the case follows. Idempotent, for the outbox. */
export async function onTerminationChanged(ctx: CommandContext, movementId: Id): Promise<void> {
  const [found] = await ctx.tx.select({ id: journeysOffboardingCase.id }).from(journeysOffboardingCase)
    .where(and(eq(journeysOffboardingCase.organizationId, ctx.organization.id), eq(journeysOffboardingCase.movementId, movementId)));
  if (!found) return;
  await settle(ctx, await findCase(ctx, found.id, { lock: true }));
}
