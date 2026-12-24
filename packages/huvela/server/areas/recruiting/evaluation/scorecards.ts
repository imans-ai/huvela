/**
 * Evaluation rounds and Scorecards (ADR 0074): the scorecards of one Candidacy at one stage form a
 * round, answered on one Interview Kit version. The request, its due date, its state and the
 * release are recruiting's; the answers are the questionnaire engine's, one response per evaluator
 * about the round in the kit version's identified Collection (class `recruitment`).
 *
 * - `requestScorecards` admits each evaluator (adding them to the hiring team as an interviewer when
 *   they are not on it) and notifies them.
 * - `saveScorecardDraft`: the evaluator's own unsent answers, resumed on any device (the engine's
 *   draft, with its version).
 * - `submitScorecard`: the evaluator's answers, once; or, with `onBehalf`, a paper scorecard typed in
 *   by someone who runs the selection, marked as recorded on the evaluator's behalf. A submitted
 *   scorecard is immutable; a later remark is a note. The round is released once every scorecard is
 *   in or waived.
 * - `closeRound`: the lead recruiter releases the round with a reason; missing scorecards are
 *   waived and their admissions withdrawn.
 *
 * An admission answered through For me › Questionnaires counts as submitted (`effectiveState`).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { type AnswerValue, type OnBehalfMeans, ON_BEHALF_MEANS, admissionStatus, admitRespondent, saveDraftAnswers, submitAnswers, submitOnBehalf, withdrawAdmission } from '../../../kernel/questionnaire';
import { LocalDate } from '../../../kernel/time';
import { type CandidacyRow, managedCandidacy, reachedCandidacy } from '../candidacies/access';
import { actorId, groupErrors, text } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import { currentMembers, findOpening, liveStages } from '../openings/openings';
import { capacitiesOn, ensureOnTeam } from './access';
import { resolveBinding } from './bindings';
import { MAX_EVALUATORS, MAX_TEXT, type ScorecardState, roundReleased } from './domain/model';
import { evaluationRoundKind, scorecardKind, scorecardRequestedType } from './kinds';
import { kitVersionsById } from './kits';
import { recruitingEvaluationRound, recruitingInterview, recruitingScorecard } from './schema';

const { refuse, notFound } = groupErrors('evaluation');

export type RoundRow = typeof recruitingEvaluationRound.$inferSelect;
export type ScorecardRow = typeof recruitingScorecard.$inferSelect;

export interface RequestScorecardsInput {
  readonly candidacyId: Id;
  /** A live stage of the Opening; default the Candidacy's current stage. */
  readonly stageId?: Id | null;
  /** Optional assertion about the bound kit, not a way to select a version. */
  readonly kitId?: Id | null;
  readonly evaluatorPersonIds: readonly Id[];
  readonly interviewId?: Id | null;
  readonly dueOn?: string | null;
}

export interface RoundResult {
  readonly roundId: Id;
  readonly released: boolean;
  /** The scorecards asked for by this request (an evaluator already asked is not asked again). */
  readonly requested: readonly { readonly id: Id; readonly evaluatorPersonId: Id }[];
}

export interface ScorecardResult {
  readonly id: Id;
  readonly state: ScorecardState;
  readonly roundReleased: boolean;
  readonly version: number;
}

const roundSubject = (round: Pick<RoundRow, 'id'>, candidacy: Pick<CandidacyRow, 'personId' | 'legalEntityId'>) =>
  ({ kind: evaluationRoundKind, id: round.id, personId: candidacy.personId, legalEntityId: candidacy.legalEntityId });
const scorecardSubject = (scorecard: Pick<ScorecardRow, 'id'>, candidacy: Pick<CandidacyRow, 'personId' | 'legalEntityId'>) =>
  ({ kind: scorecardKind, id: scorecard.id, personId: candidacy.personId, legalEntityId: candidacy.legalEntityId });

/** The rounds of these Candidacies. */
export async function roundsOf(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<RoundRow[]> {
  if (candidacyIds.length === 0) return [];
  return ctx.tx.select().from(recruitingEvaluationRound)
    .where(and(eq(recruitingEvaluationRound.organizationId, ctx.organization.id), inArray(recruitingEvaluationRound.candidacyId, [...candidacyIds])))
    .orderBy(asc(recruitingEvaluationRound.createdAt));
}

/** The scorecards of these rounds, oldest request first. */
export async function scorecardsOf(ctx: OperationContext, roundIds: readonly Id[]): Promise<ScorecardRow[]> {
  if (roundIds.length === 0) return [];
  return ctx.tx.select().from(recruitingScorecard)
    .where(and(eq(recruitingScorecard.organizationId, ctx.organization.id), inArray(recruitingScorecard.roundId, [...roundIds])))
    .orderBy(asc(recruitingScorecard.createdAt));
}

/**
 * A scorecard's state as it stands: `submitted` also when its admission was answered elsewhere
 * (For me › Questionnaires) without passing through `submitScorecard`.
 */
export async function effectiveStates(ctx: OperationContext, scorecards: readonly ScorecardRow[]): Promise<ReadonlyMap<Id, ScorecardState>> {
  const out = new Map<Id, ScorecardState>();
  for (const scorecard of scorecards) {
    if (scorecard.state === 'submitted' || scorecard.state === 'waived') {
      out.set(scorecard.id, scorecard.state);
      continue;
    }
    const status = await admissionStatus(ctx, { admissionId: scorecard.admissionId });
    out.set(scorecard.id, status.state === 'answered' ? 'submitted' : scorecard.state);
  }
  return out;
}

/** Whether each round is released, by its stored state and its scorecards' effective states. */
export async function releasedRounds(ctx: OperationContext, rounds: readonly RoundRow[]): Promise<{ released: ReadonlySet<Id>; states: ReadonlyMap<Id, ScorecardState>; scorecards: readonly ScorecardRow[] }> {
  const scorecards = await scorecardsOf(ctx, rounds.map(round => round.id));
  const states = await effectiveStates(ctx, scorecards);
  const released = new Set(rounds.filter(round => roundReleased(round.state, scorecards.filter(item => item.roundId === round.id).map(item => states.get(item.id)!))).map(round => round.id));
  return { released, states, scorecards };
}

async function updateScorecard(ctx: CommandContext, row: ScorecardRow, values: Partial<typeof recruitingScorecard.$inferInsert>): Promise<ScorecardRow> {
  const [updated] = await ctx.tx.update(recruitingScorecard).set({ ...values, version: row.version + 1 })
    .where(and(eq(recruitingScorecard.organizationId, ctx.organization.id), eq(recruitingScorecard.id, row.id))).returning();
  return updated!;
}

async function updateRound(ctx: CommandContext, row: RoundRow, values: Partial<typeof recruitingEvaluationRound.$inferInsert>): Promise<RoundRow> {
  const [updated] = await ctx.tx.update(recruitingEvaluationRound).set({ ...values, version: row.version + 1 })
    .where(and(eq(recruitingEvaluationRound.organizationId, ctx.organization.id), eq(recruitingEvaluationRound.id, row.id))).returning();
  return updated!;
}

async function lockedRound(ctx: OperationContext, id: Id): Promise<RoundRow> {
  const [row] = await ctx.tx.select().from(recruitingEvaluationRound)
    .where(and(eq(recruitingEvaluationRound.organizationId, ctx.organization.id), eq(recruitingEvaluationRound.id, id))).for('update');
  if (!row) throw notFound('evaluation_round');
  return row;
}

// ---------------------------------------------------------------------------------------------
// Requesting

/** Opens or extends the round of a Candidacy at a stage and asks each evaluator once; the command and the demo come here. */
export async function writeScorecardRequest(ctx: CommandContext, candidacy: CandidacyRow, input: RequestScorecardsInput): Promise<RoundResult> {
  if (candidacy.state !== 'active') throw refuse('domain_rule_violated', 'candidacy_closed');
  const opening = await findOpening(ctx, candidacy.openingId, { lock: true });
  const stageId = input.stageId ?? candidacy.stageId;
  const stage = (await liveStages(ctx, [candidacy.openingId])).find(item => item.id === stageId);
  if (!stage) throw refuse('invalid_input', 'stage_not_of_opening', ['stageId']);
  const evaluators = [...new Set(input.evaluatorPersonIds)];
  if (evaluators.length === 0 || evaluators.length > MAX_EVALUATORS) throw refuse('invalid_input', 'evaluators_required', ['evaluatorPersonIds']);
  let dueOn: LocalDate | null = null;
  if (input.dueOn) {
    if (!LocalDate.is(input.dueOn)) throw refuse('invalid_input', 'due_on_invalid', ['dueOn']);
    dueOn = LocalDate.parse(input.dueOn);
    if (LocalDate.isBefore(dueOn, recruitingToday(ctx))) throw refuse('invalid_input', 'due_on_past', ['dueOn']);
  }
  if (input.interviewId) {
    const [interview] = await ctx.tx.select({ candidacyId: recruitingInterview.candidacyId }).from(recruitingInterview)
      .where(and(eq(recruitingInterview.organizationId, ctx.organization.id), eq(recruitingInterview.id, input.interviewId)));
    if (!interview || interview.candidacyId !== candidacy.id) throw refuse('invalid_input', 'interview_not_of_candidacy', ['interviewId']);
  }
  await ensureOnTeam(ctx, candidacy, evaluators, 'evaluatorPersonIds');
  const members = await currentMembers(ctx, [opening.id]);
  const [existing] = await ctx.tx.select().from(recruitingEvaluationRound).where(and(
    eq(recruitingEvaluationRound.organizationId, ctx.organization.id),
    eq(recruitingEvaluationRound.candidacyId, candidacy.id),
    eq(recruitingEvaluationRound.stageId, stage.id),
  )).for('update');
  let round: RoundRow;
  if (existing) {
    const { released } = await releasedRounds(ctx, [existing]);
    if (released.has(existing.id)) throw refuse('domain_rule_violated', 'round_released');
    if (input.kitId) {
      const kitVersion = (await kitVersionsById(ctx, [existing.kitVersionId])).get(existing.kitVersionId);
      if (kitVersion && kitVersion.kitId !== input.kitId) throw refuse('invalid_input', 'round_has_another_kit', ['kitId']);
    }
    round = existing;
  }
  else {
    if (!stage.kitBinding) throw refuse('invalid_input', 'stage_kit_not_bound', ['stageId']);
    const { version, criteria } = await resolveBinding(ctx, opening, stage.kitBinding);
    if (input.kitId && version.kitId !== input.kitId) throw refuse('invalid_input', 'round_has_another_kit', ['kitId']);
    [round] = await ctx.tx.insert(recruitingEvaluationRound).values({
      organizationId: ctx.organization.id,
      candidacyId: candidacy.id,
      stageId: stage.id,
      kitVersionId: version.id,
      criterionBindings: criteria,
      interviewId: input.interviewId ?? null,
      createdBy: actorId(ctx),
    }).returning() as [RoundRow];
  }
  const kitVersion = (await kitVersionsById(ctx, [round.kitVersionId])).get(round.kitVersionId)!;
  const asked = new Set((await scorecardsOf(ctx, [round.id])).map(item => item.evaluatorPersonId));
  const requested: { id: Id; evaluatorPersonId: Id }[] = [];
  for (const personId of evaluators.filter(item => !asked.has(item))) {
    const admission = await admitRespondent(ctx, { collectionId: kitVersion.collectionId, respondent: { personId }, about: { kind: evaluationRoundKind, id: round.id } });
    const id = newId();
    await ctx.tx.insert(recruitingScorecard).values({
      id,
      organizationId: ctx.organization.id,
      roundId: round.id,
      candidacyId: candidacy.id,
      interviewId: input.interviewId ?? round.interviewId,
      evaluatorPersonId: personId,
      evaluatorRole: members.some(member => member.personId === personId && member.role === 'hiring_manager')
        ? 'hiring_manager'
        : members.some(member => member.personId === personId && member.role === 'recruiter') ? 'recruiter' : 'interviewer',
      admissionId: admission.id,
      dueOn,
      requestedBy: actorId(ctx),
    });
    requested.push({ id, evaluatorPersonId: personId });
  }
  await recordAuditEvent(ctx, {
    action: existing ? 'recruiting.scorecards.requested' : 'recruiting.evaluation_round.opened',
    subject: roundSubject(round, candidacy),
    changes: [
      ...(existing ? [] : [{ table: recruitingEvaluationRound, id: round.id, fields: [{ column: recruitingEvaluationRound.stageId, to: stage.id }, { column: recruitingEvaluationRound.kitVersionId, to: round.kitVersionId }, recruitingEvaluationRound.criterionBindings] }]),
      ...requested.map(item => ({ table: recruitingScorecard, id: item.id, fields: [recruitingScorecard.evaluatorPersonId, { column: recruitingScorecard.dueOn, to: dueOn }] })),
    ],
  });
  if (requested.length > 0) {
    for (const item of requested) {
      await emit(ctx, {
        type: scorecardRequestedType,
        recipients: [{ personId: item.evaluatorPersonId }],
        subject: { kind: scorecardKind, id: item.id },
        params: { opening: opening.confidential ? '—' : opening.title, dueOn: dueOn ?? '—' },
        key: `${scorecardRequestedType.key}:${item.id}`,
      });
    }
  }
  return { roundId: round.id, released: false, requested };
}

/** Asks evaluators for scorecards on a Candidacy at a stage, opening its round with a kit if none is open. */
export const requestScorecards = defineCommand('recruiting.requestScorecards', async (ctx, input: RequestScorecardsInput): Promise<RoundResult> =>
  writeScorecardRequest(ctx, await managedCandidacy(ctx, input.candidacyId, { expectVersion: false }), input));

// ---------------------------------------------------------------------------------------------
// Answering

/** Read the card again after locking the round, so submission and waiver cannot deadlock or use a stale state. */
async function findScorecard(ctx: OperationContext, id: Id): Promise<ScorecardRow> {
  const [row] = await ctx.tx.select().from(recruitingScorecard)
    .where(and(eq(recruitingScorecard.organizationId, ctx.organization.id), eq(recruitingScorecard.id, id)));
  if (!row) throw notFound('scorecard');
  return row;
}

/** The viewer's own scorecard, under its round lock and reached through the team or a Grant. */
async function ownScorecard(ctx: CommandContext, id: Id): Promise<{ row: ScorecardRow; candidacy: CandidacyRow; round: RoundRow }> {
  const me = await linkedPersonOf(ctx);
  const row = await findScorecard(ctx, id);
  if (me === null || row.evaluatorPersonId !== me) throw notFound('scorecard');
  const reached = await reachedCandidacy(ctx, row.candidacyId);
  const round = await lockedRound(ctx, row.roundId);
  return { row: await findScorecard(ctx, id), candidacy: reached.row, round };
}

/** The scorecard can still be answered: not submitted or waived, its round not released, the Candidacy active. */
async function stillOpen(ctx: OperationContext, row: ScorecardRow, round: RoundRow, candidacy: CandidacyRow): Promise<void> {
  const state = (await effectiveStates(ctx, [row])).get(row.id);
  if (state === 'submitted') throw refuse('domain_rule_violated', 'scorecard_submitted');
  if (state === 'waived') throw refuse('domain_rule_violated', 'scorecard_waived');
  if (round.state === 'released') throw refuse('domain_rule_violated', 'round_released');
  if (candidacy.state !== 'active') throw refuse('domain_rule_violated', 'candidacy_closed');
}

/** Saves the evaluator's unsent answers; `draftVersion` is the draft's version as last read (0: none yet). */
export const saveScorecardDraft = defineCommand('recruiting.saveScorecardDraft', async (ctx, input: { id: Id; answers: Readonly<Record<string, AnswerValue>>; draftVersion: number }) => {
  const { row, candidacy, round } = await ownScorecard(ctx, input.id);
  await stillOpen(ctx, row, round, candidacy);
  const draft = await saveDraftAnswers(ctx, { admissionId: row.admissionId, answers: input.answers, expectedVersion: input.draftVersion });
  const updated = row.state === 'requested' ? await updateScorecard(ctx, row, { state: 'draft' }) : row;
  await recordAuditEvent(ctx, {
    action: 'recruiting.scorecard.draft_saved',
    subject: scorecardSubject(row, candidacy),
    changes: row.state === 'requested' ? [{ table: recruitingScorecard, id: row.id, fields: [{ column: recruitingScorecard.state, from: 'requested', to: 'draft' }] }] : [],
  });
  return { id: updated.id, state: updated.state, draftVersion: draft.version, savedAt: draft.savedAt };
});

/** Marks a scorecard submitted and releases its round when it was the last one awaited. */
async function markSubmitted(ctx: CommandContext, row: ScorecardRow, round: RoundRow, onBehalf: boolean): Promise<{ scorecard: ScorecardRow; released: boolean }> {
  const scorecard = await updateScorecard(ctx, row, { state: 'submitted', submittedAt: ctx.clock.now(), onBehalf });
  const { released } = await releasedRounds(ctx, [round]);
  if (released.has(round.id) && round.state === 'open') await updateRound(ctx, round, { state: 'released', releasedAt: ctx.clock.now(), releasedBy: null });
  return { scorecard, released: released.has(round.id) };
}

export interface SubmitScorecardInput {
  readonly id: Id;
  readonly answers: Readonly<Record<string, AnswerValue>>;
  /** A paper scorecard typed in by staff who run the selection, for the evaluator. */
  readonly onBehalf?: { readonly means: OnBehalfMeans; readonly note?: string | null } | null;
}

/**
 * Submits a scorecard, once: the evaluator's own, or one taken on paper, typed in by someone who
 * runs the selection (`onBehalf`). The engine checks every answer (the recommendation is required).
 */
export const submitScorecard = defineCommand('recruiting.submitScorecard', async (ctx, input: SubmitScorecardInput): Promise<ScorecardResult> => {
  let row: ScorecardRow;
  let candidacy: CandidacyRow;
  let round: RoundRow;
  if (input.onBehalf) {
    if (!(ON_BEHALF_MEANS as readonly string[]).includes(input.onBehalf.means)) throw refuse('invalid_input', 'means_invalid', ['onBehalf', 'means']);
    const found = await findScorecard(ctx, input.id);
    candidacy = await managedCandidacy(ctx, found.candidacyId, { expectVersion: false });
    if (found.evaluatorPersonId === await linkedPersonOf(ctx)) throw refuse('invalid_input', 'own_scorecard_on_behalf', ['onBehalf']);
    round = await lockedRound(ctx, found.roundId);
    row = await findScorecard(ctx, found.id);
  }
  else {
    ({ row, candidacy, round } = await ownScorecard(ctx, input.id));
  }
  await stillOpen(ctx, row, round, candidacy);
  if (input.onBehalf) {
    const note = text(input.onBehalf.note);
    if (note !== null && note.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', ['onBehalf', 'note']);
    await submitOnBehalf(ctx, {
      admissionId: row.admissionId,
      answers: input.answers,
      means: input.onBehalf.means,
      note,
      subject: { personId: candidacy.personId, legalEntityId: candidacy.legalEntityId, unitId: candidacy.unitId },
    });
  }
  else {
    await submitAnswers(ctx, { admissionId: row.admissionId, answers: input.answers });
  }
  const { scorecard, released } = await markSubmitted(ctx, row, round, Boolean(input.onBehalf));
  await recordAuditEvent(ctx, {
    action: input.onBehalf ? 'recruiting.scorecard.recorded_on_behalf' : 'recruiting.scorecard.submitted',
    subject: scorecardSubject(row, candidacy),
    changes: [{ table: recruitingScorecard, id: row.id, fields: [{ column: recruitingScorecard.state, from: row.state, to: 'submitted' }, { column: recruitingScorecard.onBehalf, to: scorecard.onBehalf }] }],
  });
  return { id: scorecard.id, state: scorecard.state, roundReleased: released, version: scorecard.version };
});

/**
 * Closes an open round with a reason: only its Opening's lead recruiter. Scorecards still missing
 * are waived and their admissions withdrawn; one answered elsewhere counts as submitted. Send the
 * round's version last read.
 */
export const closeRound = defineCommand('recruiting.closeRound', async (ctx, input: { id: Id; reason: string }): Promise<{ id: Id; released: true; waived: number; version: number }> => {
  const [head] = await ctx.tx.select({ candidacyId: recruitingEvaluationRound.candidacyId }).from(recruitingEvaluationRound)
    .where(and(eq(recruitingEvaluationRound.organizationId, ctx.organization.id), eq(recruitingEvaluationRound.id, input.id)));
  if (!head) throw notFound('evaluation_round');
  const { row: candidacy } = await reachedCandidacy(ctx, head.candidacyId);
  const round = await lockedRound(ctx, input.id);
  if (!(await capacitiesOn(ctx, candidacy.openingId)).leadRecruiter) throw refuse('no_access', 'lead_recruiter_only');
  ctx.expectVersion(round.version);
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (reason.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', ['reason']);
  if (round.state === 'released') throw refuse('domain_rule_violated', 'round_released');
  const scorecards = await scorecardsOf(ctx, [round.id]);
  const states = await effectiveStates(ctx, scorecards);
  let waived = 0;
  for (const scorecard of scorecards) {
    const state = states.get(scorecard.id);
    if (state === 'submitted' && scorecard.state !== 'submitted') await updateScorecard(ctx, scorecard, { state: 'submitted', submittedAt: ctx.clock.now() });
    if (state !== 'requested' && state !== 'draft') continue;
    await withdrawAdmission(ctx, { admissionId: scorecard.admissionId, reason });
    await updateScorecard(ctx, scorecard, { state: 'waived' });
    waived += 1;
  }
  const updated = await updateRound(ctx, round, { state: 'released', releasedAt: ctx.clock.now(), releasedBy: actorId(ctx), closeReason: reason });
  await recordAuditEvent(ctx, {
    action: 'recruiting.evaluation_round.closed',
    subject: roundSubject(round, candidacy),
    reason,
    changes: [{ table: recruitingEvaluationRound, id: round.id, fields: [{ column: recruitingEvaluationRound.state, from: 'open', to: 'released' }, recruitingEvaluationRound.closeReason] }],
  });
  return { id: updated.id, released: true, waived, version: updated.version };
});
