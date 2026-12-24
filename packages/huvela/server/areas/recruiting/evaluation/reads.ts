/**
 * The evaluation group's reads: the evaluation of one Candidacy in the viewer's role, the viewer's
 * own interviews and scorecards (My interviews, on a phone), the form of one scorecard, and an
 * Interview's calendar file.
 *
 * Every read reaches the Candidacy through the candidacies group, in the viewer's role, with its
 * identity projection: the candidate's name only where the viewer's sight shows it. Scorecards are
 * shown by `scorecardSight` (independence): content only to their evaluator, to another evaluator
 * of the round who has submitted, and to recruiters and the hiring manager once the round is
 * released; the answers are read from the questionnaire engine, which checks the reader holds
 * `recruitment` about the candidate. Decisions are shown to recruiters and the hiring manager.
 * Nothing is sorted or totalled by a score (ADR 0073).
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type AnswerValue, type IdentifiedResponse, NOT_APPLICABLE, type OnBehalfMeans, admissionToAnswer, collectionResponses } from '../../../kernel/questionnaire';
import { Duration } from '../../../kernel/quantities';
import { Instant, type LocalDate, type TimeZone } from '../../../kernel/time';
import { type ReachedCandidacy, reachedCandidacies, reachedCandidacy } from '../candidacies/access';
import type { ViewerRole } from '../candidacies/domain/model';
import { recruitingCandidacy } from '../candidacies/schema';
import { sightsOf } from '../candidacies/sight';
import type { StageKind } from '../configuration/domain/model';
import { groupErrors } from '../configuration/errors';
import { PARTICIPATE, RECRUITING_VIEW } from '../configuration/kinds';
import type { MessageLocale } from '../messages/domain/render';
import { type OpeningRow, currentMembers, findOpening, liveStages } from '../openings/openings';
import { recruitingOpeningStage } from '../openings/schema';
import { capacitiesOn, readerOf, runsOpening } from './access';
import {
  COMMENT_ITEM, type DecisionOutcome, type DecisionRight, type DecisionStatus, type DeciderRole, type InterviewMode, type InterviewState, type KitQuestion, type NoShowParty,
  RECOMMENDATION_ITEM, type Recommendation, type ScorecardSight, type ScorecardState, awaitsOutcome, calendarFile, scorecardSight,
} from './domain/model';
import { decisionCapacity, decisionsOf, statusUnderPolicy } from './decisions';
import type { CriterionBinding } from './bindings';
import { type InterviewRow, interviewRows, participantsOf } from './interviews';
import { evaluationRoundKind } from './kinds';
import { type KitVersionRow, kitVersionsById } from './kits';
import { type RoundRow, type ScorecardRow, releasedRounds, roundsOf } from './scorecards';
import { recruitingInterviewParticipant, recruitingScorecard } from './schema';

const { notFound, noPermission } = groupErrors('evaluation');

/** How far back My interviews keeps a past Interview. */
const RECENT_DAYS = 30;

export interface StageRef {
  readonly id: Id;
  readonly name: string | null;
  readonly kind: StageKind | null;
}

export interface PersonRef {
  readonly personId: Id;
  readonly name: string | null;
}

export type InterviewAction = 'reschedule' | 'cancel' | 'record_outcome';

export interface InterviewView {
  readonly id: Id;
  readonly stage: StageRef;
  readonly startsAt: Instant;
  readonly timeZone: TimeZone;
  readonly durationMinutes: number;
  readonly mode: InterviewMode;
  readonly place: string | null;
  readonly link: string | null;
  readonly state: InterviewState;
  readonly noShowParty: NoShowParty | null;
  readonly cancelReason: string | null;
  readonly sequence: number;
  readonly organiser: PersonRef | null;
  readonly interviewers: readonly PersonRef[];
  readonly outsideAttendees: readonly string[];
  /** The viewer is one of its interviewers. */
  readonly mine: boolean;
  /** Its end has passed and nobody said whether it was held. */
  readonly awaitsOutcome: boolean;
  readonly actions: readonly InterviewAction[];
  readonly version: number;
}

export interface KitQuestionView {
  readonly id: string;
  readonly kind: KitQuestion['kind'];
  readonly text: string;
  readonly anchors: string | null;
  readonly criterion: CriterionBinding | null;
}

/** A rated question's answer: a point of 1 to 4, "not observed", or none. */
export type RatingValue = number | 'not_observed' | null;

export interface ScorecardContent {
  readonly recommendation: Recommendation | null;
  readonly answers: readonly { readonly questionId: string; readonly kind: KitQuestion['kind']; readonly text: string; readonly value: RatingValue | string; readonly criterion: CriterionBinding | null }[];
  readonly comment: string | null;
  /** Typed in by staff from a paper scorecard. */
  readonly onBehalf: { readonly means: OnBehalfMeans; readonly note: string | null } | null;
}

export interface ScorecardView {
  readonly id: Id;
  readonly evaluator: PersonRef;
  readonly state: ScorecardState;
  readonly dueOn: LocalDate | null;
  readonly submittedAt: Instant | null;
  readonly mine: boolean;
  readonly sight: Exclude<ScorecardSight, 'none'>;
  /** Only where `sight` is `content` and the scorecard was submitted. */
  readonly content: ScorecardContent | null;
}

export type RoundAction = 'close' | 'request' | 'record_on_behalf';

export interface RoundView {
  readonly id: Id;
  readonly stage: StageRef;
  readonly kit: { readonly id: Id; readonly name: string; readonly number: number };
  readonly state: 'open' | 'released';
  readonly closeReason: string | null;
  readonly interviewId: Id | null;
  readonly scorecards: readonly ScorecardView[];
  /** Scorecards the viewer may not see yet, counted. */
  readonly hidden: number;
  readonly mine: { readonly id: Id; readonly state: ScorecardState } | null;
  readonly actions: readonly RoundAction[];
  readonly version: number;
}

export interface DecisionView {
  readonly id: Id;
  readonly outcome: DecisionOutcome;
  readonly decidedAs: DeciderRole;
  readonly decider: PersonRef;
  readonly present: readonly PersonRef[];
  readonly rationale: string | null;
  readonly conflictNote: string | null;
  readonly sittingOn: LocalDate | null;
  readonly scorecards: number;
  readonly at: Instant;
}

export type EvaluationAction = 'schedule' | 'request_scorecards' | 'decide';

export interface EvaluationView {
  readonly candidacyId: Id;
  readonly team: readonly PersonRef[];
  readonly viewerRole: ViewerRole;
  readonly decisionRight: DecisionRight;
  /** The current Decision; `null` for an interviewer. */
  readonly decision: DecisionStatus | null;
  /** The capacity the viewer may decide in now, or `null`. */
  readonly decideAs: DeciderRole | null;
  readonly atDecisionStage: boolean;
  readonly interviews: readonly InterviewView[];
  readonly rounds: readonly RoundView[];
  /** `null` for an interviewer. */
  readonly decisions: readonly DecisionView[] | null;
  readonly actions: readonly EvaluationAction[];
}

// ---------------------------------------------------------------------------------------------
// Shared pieces

async function namesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  return people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
}

async function stagesOf(ctx: OperationContext, ids: readonly Id[]): Promise<ReadonlyMap<Id, StageRef>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: recruitingOpeningStage.id, name: recruitingOpeningStage.name, kind: recruitingOpeningStage.kind }).from(recruitingOpeningStage)
    .where(and(eq(recruitingOpeningStage.organizationId, ctx.organization.id), inArray(recruitingOpeningStage.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

const stageRef = (stages: ReadonlyMap<Id, StageRef>, id: Id): StageRef => stages.get(id) ?? { id, name: null, kind: null };

const ended = (ctx: OperationContext, row: InterviewRow) => !Instant.isBefore(ctx.clock.now(), Instant.plus(row.startsAt, Duration.minutes(row.durationMinutes)));

const questionsOf = (version: KitVersionRow, bindings: RoundRow['criterionBindings']): KitQuestionView[] =>
  version.questions.filter(item => !item.retired).map(item => ({ id: item.id, kind: item.kind, text: item.text, anchors: item.anchors, criterion: bindings?.find(binding => binding.questionId === item.id) ?? null }));

export function contentOf(version: KitVersionRow, bindings: RoundRow['criterionBindings'], answers: Readonly<Record<string, AnswerValue>>, onBehalf: ScorecardContent['onBehalf']): ScorecardContent {
  const recommendation = answers[RECOMMENDATION_ITEM];
  const comment = answers[COMMENT_ITEM];
  return {
    recommendation: typeof recommendation === 'string' ? recommendation as Recommendation : null,
    answers: questionsOf(version, bindings).map((question) => {
      const value = answers[question.id];
      if (question.kind === 'rating') {
        const rating: RatingValue = value === NOT_APPLICABLE ? 'not_observed' : typeof value === 'number' ? value : null;
        return { questionId: question.id, kind: question.kind, text: question.text, value: rating, criterion: question.criterion };
      }
      return { questionId: question.id, kind: question.kind, text: question.text, value: typeof value === 'string' ? value : null, criterion: question.criterion };
    }),
    comment: typeof comment === 'string' ? comment : null,
    onBehalf,
  };
}

function interviewViews(ctx: OperationContext, rows: readonly InterviewRow[], input: {
  participants: Awaited<ReturnType<typeof participantsOf>>;
  stages: ReadonlyMap<Id, StageRef>;
  names: ReadonlyMap<Id, string>;
  me: Id | null;
  manage: boolean;
}): InterviewView[] {
  return [...rows].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((row) => {
    const mine = input.participants.filter(item => item.interviewId === row.id);
    const interviewers = mine.flatMap(item => (item.role === 'interviewer' && item.personId ? [item.personId] : []));
    const own = input.me !== null && interviewers.includes(input.me);
    const waiting = awaitsOutcome(row.state, ended(ctx, row));
    const actions: InterviewAction[] = [];
    if (row.state === 'scheduled' && input.manage) actions.push('reschedule', 'cancel');
    if (row.state === 'scheduled' && (input.manage || own) && !Instant.isBefore(ctx.clock.now(), row.startsAt)) actions.push('record_outcome');
    return {
      id: row.id,
      stage: stageRef(input.stages, row.stageId),
      startsAt: row.startsAt,
      timeZone: row.timeZone,
      durationMinutes: row.durationMinutes,
      mode: row.mode,
      place: row.place,
      link: row.link,
      state: row.state,
      noShowParty: row.noShowParty,
      cancelReason: row.cancelReason,
      sequence: row.sequence,
      organiser: row.organiserPersonId ? { personId: row.organiserPersonId, name: input.names.get(row.organiserPersonId) ?? null } : null,
      interviewers: interviewers.map(personId => ({ personId, name: input.names.get(personId) ?? null })),
      outsideAttendees: mine.flatMap(item => (item.role === 'outside' && item.outsideName ? [item.outsideName] : [])),
      mine: own,
      awaitsOutcome: waiting,
      actions,
      version: row.version,
    };
  });
}

/** The answers of a round's submitted scorecards the reader may read, by evaluator. */
async function answersOfRound(ctx: OperationContext, reached: ReachedCandidacy, round: RoundRow, version: KitVersionRow): Promise<ReadonlyMap<Id, IdentifiedResponse>> {
  const responses = await collectionResponses(ctx, { collectionId: version.collectionId, about: { kind: evaluationRoundKind, id: round.id }, reader: readerOf(reached) });
  return new Map(responses.map(response => [response.respondentPersonId, response]));
}

// ---------------------------------------------------------------------------------------------
// The evaluation of one Candidacy

/** The interviews, rounds with their scorecards and Decisions of a Candidacy, in the viewer's role. */
export const evaluationOf = defineQuery('recruiting.evaluationOf', async (ctx, input: { candidacyId: Id }): Promise<EvaluationView> => {
  const reached = await reachedCandidacy(ctx, input.candidacyId);
  const { row, role } = reached;
  const opening = await findOpening(ctx, row.openingId);
  const manage = reached.granted && await runsOpening(ctx, opening);
  const capacities = await capacitiesOn(ctx, row.openingId);
  const me = capacities.personId;
  const interviews = await interviewRows(ctx, { candidacyIds: [row.id] });
  const participants = await participantsOf(ctx, interviews.map(item => item.id));
  const rounds = await roundsOf(ctx, [row.id]);
  const { released, states, scorecards } = await releasedRounds(ctx, rounds);
  const versions = await kitVersionsById(ctx, rounds.map(round => round.kitVersionId));
  const showDecisions = role !== 'interviewer';
  const team = manage ? [...new Set((await currentMembers(ctx, [row.openingId])).map(member => member.personId))].filter(id => id !== row.personId) : [];
  const decisions = showDecisions ? await decisionsOf(ctx, [row.id]) : [];
  const stages = await stagesOf(ctx, [...interviews.map(item => item.stageId), ...rounds.map(item => item.stageId), ...decisions.map(item => item.stageId), row.stageId]);
  const names = await namesOf(ctx, [
    ...participants.flatMap(item => (item.personId ? [item.personId] : [])),
    ...interviews.flatMap(item => (item.organiserPersonId ? [item.organiserPersonId] : [])),
    ...scorecards.map(item => item.evaluatorPersonId),
    ...decisions.flatMap(item => [item.deciderPersonId, ...item.present]),
    ...team,
  ]);

  const roundViews: RoundView[] = [];
  for (const round of rounds) {
    const version = versions.get(round.kitVersionId)!;
    const isReleased = released.has(round.id);
    const own = scorecards.find(item => item.roundId === round.id && item.evaluatorPersonId === me) ?? null;
    const ownSubmitted = own !== null && states.get(own.id) === 'submitted';
    const ofRound = scorecards.filter(item => item.roundId === round.id);
    const sights = new Map(ofRound.map(item => [item.id, scorecardSight({ role, own: item.id === own?.id, ownSubmitted, released: isReleased })]));
    const wantsContent = ofRound.some(item => sights.get(item.id) === 'content' && states.get(item.id) === 'submitted');
    const answers: ReadonlyMap<Id, IdentifiedResponse> = wantsContent ? await answersOfRound(ctx, reached, round, version) : new Map();
    const visible = ofRound.filter(item => sights.get(item.id) !== 'none');
    const actions: RoundAction[] = [];
    if (!isReleased && capacities.leadRecruiter) actions.push('close');
    if (!isReleased && manage) actions.push('request', 'record_on_behalf');
    roundViews.push({
      id: round.id,
      stage: stageRef(stages, round.stageId),
      kit: { id: version.kitId, name: version.name, number: version.number },
      state: isReleased ? 'released' : 'open',
      closeReason: role === 'recruiter' ? round.closeReason : null,
      interviewId: round.interviewId,
      scorecards: visible.map((item) => {
        const state = states.get(item.id)!;
        const sight = sights.get(item.id) as Exclude<ScorecardSight, 'none'>;
        const response = sight === 'content' && state === 'submitted' ? answers.get(item.evaluatorPersonId) ?? null : null;
        return {
          id: item.id,
          evaluator: { personId: item.evaluatorPersonId, name: names.get(item.evaluatorPersonId) ?? null },
          state,
          dueOn: item.dueOn,
          submittedAt: item.submittedAt,
          mine: item.id === own?.id,
          sight,
          content: response ? contentOf(version, round.criterionBindings, response.answers, response.onBehalf ? { means: response.onBehalf.means, note: response.onBehalf.note } : null) : null,
        };
      }),
      hidden: ofRound.length - visible.length,
      mine: own ? { id: own.id, state: states.get(own.id)! } : null,
      actions,
      version: round.version,
    });
  }

  const current = (await liveStages(ctx, [row.openingId])).find(item => item.id === row.stageId);
  const atDecisionStage = row.state === 'active' && current?.kind === 'decision';
  const decideAs = atDecisionStage && me !== null && me !== row.personId ? decisionCapacity(opening, capacities, decisions) : null;
  const actions: EvaluationAction[] = [];
  if (manage && row.state === 'active') {
    actions.push('schedule');
    const currentRound = rounds.find(round => round.stageId === row.stageId);
    if (current && (currentRound ? !released.has(currentRound.id) : current.kitBinding !== null)) actions.push('request_scorecards');
  }
  if (decideAs !== null) actions.push('decide');
  return {
    candidacyId: row.id,
    team: team.map(personId => ({ personId, name: names.get(personId) ?? null })),
    viewerRole: role,
    decisionRight: opening.decisionRight,
    decision: showDecisions ? statusUnderPolicy(opening, decisions) : null,
    decideAs,
    atDecisionStage,
    interviews: interviewViews(ctx, interviews, { participants, stages, names, me, manage }),
    rounds: roundViews,
    decisions: showDecisions
      ? decisions.map(item => ({
          id: item.id,
          outcome: item.outcome,
          decidedAs: item.decidedAs,
          decider: { personId: item.deciderPersonId, name: names.get(item.deciderPersonId) ?? null },
          present: item.present.map(personId => ({ personId, name: names.get(personId) ?? null })),
          rationale: item.rationale,
          conflictNote: item.conflictNote,
          sittingOn: item.sittingOn,
          scorecards: item.scorecardIds.length,
          at: item.at,
        }))
      : null,
    actions,
  };
});

// ---------------------------------------------------------------------------------------------
// My interviews and scorecards (phone-first)

export interface CandidateLabel {
  readonly candidacyId: Id;
  /** `null` while the identity is hidden from the viewer: shown as "Candidate {number}". */
  readonly name: string | null;
  readonly number: number;
  readonly opening: { readonly id: Id; readonly number: string; readonly title: string };
}

async function labelsOf(ctx: OperationContext, reached: readonly ReachedCandidacy[]): Promise<ReadonlyMap<Id, CandidateLabel>> {
  const sights = await sightsOf(ctx, reached);
  const names = await namesOf(ctx, reached.filter(item => sights.get(item.row.id)?.name).map(item => item.row.personId));
  const openings = new Map<Id, OpeningRow>();
  for (const id of new Set(reached.map(item => item.row.openingId))) openings.set(id, await findOpening(ctx, id));
  return new Map(reached.map((item) => {
    const opening = openings.get(item.row.openingId)!;
    return [item.row.id, {
      candidacyId: item.row.id,
      name: sights.get(item.row.id)?.name ? names.get(item.row.personId) ?? null : null,
      number: item.row.number,
      opening: { id: opening.id, number: opening.number, title: opening.title },
    }];
  }));
}

export interface MyScorecardRef {
  readonly id: Id;
  readonly state: ScorecardState;
}

export interface MyInterview {
  readonly id: Id;
  readonly candidate: CandidateLabel;
  readonly stage: StageRef;
  readonly startsAt: Instant;
  readonly timeZone: TimeZone;
  readonly durationMinutes: number;
  readonly mode: InterviewMode;
  readonly place: string | null;
  readonly link: string | null;
  readonly state: InterviewState;
  readonly awaitsOutcome: boolean;
  readonly scorecard: MyScorecardRef | null;
  readonly version: number;
}

/** Specialist worklist, still projected through Candidacy reach and identity hiding. */
export const recruitingInterviews = defineQuery('recruiting.interviews', async (ctx, _input: Record<string, never>): Promise<MyInterview[]> => {
  if (!ctx.can(RECRUITING_VIEW)) throw noPermission(RECRUITING_VIEW);
  const reached = await reachedCandidacies(ctx);
  const labels = await labelsOf(ctx, reached);
  const manageable = new Set<Id>();
  for (const openingId of new Set(reached.filter(item => item.granted).map(item => item.row.openingId))) {
    if (await runsOpening(ctx, await findOpening(ctx, openingId))) manageable.add(openingId);
  }
  const rows = await interviewRows(ctx, { candidacyIds: reached.map(item => item.row.id) });
  const stages = await stagesOf(ctx, rows.map(row => row.stageId));
  return rows.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).flatMap((row) => {
    const candidate = labels.get(row.candidacyId);
    if (!candidate) return [];
    return [{
      id: row.id, candidate, stage: stageRef(stages, row.stageId), startsAt: row.startsAt, timeZone: row.timeZone,
      durationMinutes: row.durationMinutes, mode: row.mode, place: row.place, link: row.link, state: row.state,
      awaitsOutcome: awaitsOutcome(row.state, ended(ctx, row)) && manageable.has(row.openingId), scorecard: null, version: row.version,
    }];
  });
});

async function myScorecardRows(ctx: OperationContext, me: Id): Promise<ScorecardRow[]> {
  return ctx.tx.select().from(recruitingScorecard)
    .where(and(eq(recruitingScorecard.organizationId, ctx.organization.id), eq(recruitingScorecard.evaluatorPersonId, me)))
    .orderBy(desc(recruitingScorecard.createdAt)).limit(100);
}

/**
 * The viewer's Interviews as an interviewer, still reached through the hiring team: those waiting
 * for "held or no-show" first, then upcoming ones, then the last month's, each with the scorecard
 * asked of the viewer.
 */
export const myInterviews = defineQuery('recruiting.myInterviews', async (ctx, _input: Record<string, never>): Promise<MyInterview[]> => {
  if (!ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  const me = await linkedPersonOf(ctx);
  if (me === null) return [];
  const mine = await ctx.tx.select({ interviewId: recruitingInterviewParticipant.interviewId }).from(recruitingInterviewParticipant)
    .where(and(eq(recruitingInterviewParticipant.organizationId, ctx.organization.id), eq(recruitingInterviewParticipant.personId, me), eq(recruitingInterviewParticipant.role, 'interviewer')));
  const since = Instant.minus(ctx.clock.now(), Duration.hours(24 * RECENT_DAYS));
  const rows = (await interviewRows(ctx, { ids: mine.map(item => item.interviewId) }))
    .filter(row => row.state !== 'cancelled' && (row.state === 'scheduled' || !Instant.isBefore(row.startsAt, since)));
  if (rows.length === 0) return [];
  const reached = await reachedCandidacies(ctx, inArray(recruitingCandidacy.id, [...new Set(rows.map(row => row.candidacyId))]));
  const labels = await labelsOf(ctx, reached);
  const stages = await stagesOf(ctx, rows.map(row => row.stageId));
  const scorecards = await myScorecardRows(ctx, me);
  const { states } = await releasedRounds(ctx, await roundsOf(ctx, [...new Set(scorecards.map(item => item.candidacyId))]));
  const rank = (item: MyInterview) => (item.awaitsOutcome ? 0 : item.state === 'scheduled' ? 1 : 2);
  return rows.flatMap((row) => {
    const candidate = labels.get(row.candidacyId);
    if (!candidate) return [];
    const scorecard = scorecards.find(item => item.interviewId === row.id) ?? scorecards.find(item => item.candidacyId === row.candidacyId) ?? null;
    return [{
      id: row.id,
      candidate,
      stage: stageRef(stages, row.stageId),
      startsAt: row.startsAt,
      timeZone: row.timeZone,
      durationMinutes: row.durationMinutes,
      mode: row.mode,
      place: row.place,
      link: row.link,
      state: row.state,
      awaitsOutcome: awaitsOutcome(row.state, ended(ctx, row)),
      scorecard: scorecard ? { id: scorecard.id, state: states.get(scorecard.id) ?? scorecard.state } : null,
      version: row.version,
    }];
  }).sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt)));
});

export interface MyScorecard {
  readonly id: Id;
  readonly candidate: CandidateLabel;
  readonly stage: StageRef;
  readonly state: ScorecardState;
  readonly dueOn: LocalDate | null;
  readonly submittedAt: Instant | null;
  readonly roundReleased: boolean;
}

/** The scorecards asked of the viewer, still to fill first (by due date), then the submitted ones. */
export const myScorecards = defineQuery('recruiting.myScorecards', async (ctx, _input: Record<string, never>): Promise<MyScorecard[]> => {
  if (!ctx.can(PARTICIPATE)) throw noPermission(PARTICIPATE);
  const me = await linkedPersonOf(ctx);
  if (me === null) return [];
  const scorecards = await myScorecardRows(ctx, me);
  if (scorecards.length === 0) return [];
  const reached = await reachedCandidacies(ctx, inArray(recruitingCandidacy.id, [...new Set(scorecards.map(item => item.candidacyId))]));
  const labels = await labelsOf(ctx, reached);
  const rounds = await roundsOf(ctx, [...new Set(scorecards.map(item => item.candidacyId))]);
  const { released, states } = await releasedRounds(ctx, rounds);
  const stages = await stagesOf(ctx, rounds.map(round => round.stageId));
  const open = (state: ScorecardState) => state === 'requested' || state === 'draft';
  return scorecards.flatMap((item) => {
    const candidate = labels.get(item.candidacyId);
    const round = rounds.find(entry => entry.id === item.roundId);
    const state = states.get(item.id) ?? item.state;
    if (!candidate || !round || state === 'waived') return [];
    return [{
      id: item.id,
      candidate,
      stage: stageRef(stages, round.stageId),
      state,
      dueOn: item.dueOn,
      submittedAt: item.submittedAt,
      roundReleased: released.has(round.id),
    }];
  }).sort((a, b) => Number(open(b.state)) - Number(open(a.state)) || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
});

export interface ScorecardForm {
  readonly id: Id;
  /** `own`: the viewer's; `on_behalf`: a paper scorecard typed in by staff for its evaluator. */
  readonly mode: 'own' | 'on_behalf';
  readonly state: ScorecardState;
  readonly candidate: CandidateLabel;
  readonly stage: StageRef;
  readonly evaluator: PersonRef;
  readonly dueOn: LocalDate | null;
  readonly kit: { readonly name: string; readonly guidance: string | null; readonly locale: MessageLocale; readonly questions: readonly KitQuestionView[] };
  /** The viewer's saved, unsent answers (own only). */
  readonly draft: { readonly answers: Readonly<Record<string, AnswerValue>>; readonly version: number } | null;
  readonly open: boolean;
}

/**
 * One scorecard to fill: the viewer's own (with their draft), or, for someone who runs the
 * selection, another evaluator's to type in from paper. `not_found` for anyone else.
 */
export const scorecardForm = defineQuery('recruiting.scorecardForm', async (ctx, input: { id: Id }): Promise<ScorecardForm> => {
  if (!ctx.can(PARTICIPATE) && !ctx.can(RECRUITING_VIEW)) throw noPermission(PARTICIPATE);
  const [row] = await ctx.tx.select().from(recruitingScorecard)
    .where(and(eq(recruitingScorecard.organizationId, ctx.organization.id), eq(recruitingScorecard.id, input.id)));
  if (!row) throw notFound('scorecard');
  const me = await linkedPersonOf(ctx);
  const reached = await reachedCandidacy(ctx, row.candidacyId);
  const own = me !== null && row.evaluatorPersonId === me;
  if (!own && !(reached.granted && await runsOpening(ctx, await findOpening(ctx, reached.row.openingId)))) throw notFound('scorecard');
  const rounds = await roundsOf(ctx, [row.candidacyId]);
  const round = rounds.find(item => item.id === row.roundId)!;
  const { released, states } = await releasedRounds(ctx, [round]);
  const version = (await kitVersionsById(ctx, [round.kitVersionId])).get(round.kitVersionId)!;
  const label = (await labelsOf(ctx, [reached])).get(reached.row.id)!;
  const stage = stageRef(await stagesOf(ctx, [round.stageId]), round.stageId);
  const state = states.get(row.id) ?? row.state;
  const open = (state === 'requested' || state === 'draft') && !released.has(round.id) && reached.row.state === 'active';
  let draft: ScorecardForm['draft'] = null;
  if (own && open) {
    const admission = await admissionToAnswer(ctx, { admissionId: row.admissionId });
    draft = admission.draft ? { answers: admission.draft.answers, version: admission.draft.version } : null;
  }
  const names = await namesOf(ctx, [row.evaluatorPersonId]);
  return {
    id: row.id,
    mode: own ? 'own' : 'on_behalf',
    state,
    candidate: label,
    stage,
    evaluator: { personId: row.evaluatorPersonId, name: names.get(row.evaluatorPersonId) ?? null },
    dueOn: row.dueOn,
    kit: { name: version.name, guidance: version.guidance, locale: version.locale, questions: questionsOf(version, round.criterionBindings) },
    draft,
    open,
  };
});

// --------------------------------------------------------------------------------------------- The
// calendar file

export interface CalendarFileView {
  readonly fileName: string;
  readonly contentType: 'text/calendar';
  readonly content: string;
}

/**
 * An Interview's `.ics`, for anyone who reaches its Candidacy. It names the stage and the Opening,
 * never the candidate: calendars travel to services outside Huvela.
 */
export const interviewCalendarFile = defineQuery('recruiting.interviewCalendarFile', async (ctx, input: { id: Id }): Promise<CalendarFileView> => {
  if (!ctx.can(PARTICIPATE) && !ctx.can(RECRUITING_VIEW)) throw noPermission(PARTICIPATE);
  const [row] = await interviewRows(ctx, { ids: [input.id] });
  if (!row) throw notFound('interview');
  await reachedCandidacy(ctx, row.candidacyId);
  const opening = await findOpening(ctx, row.openingId);
  const stage = stageRef(await stagesOf(ctx, [row.stageId]), row.stageId);
  const title = opening.confidential ? opening.number : `${opening.number} · ${opening.title}`;
  const content = calendarFile({
    uid: row.calendarUid,
    sequence: row.sequence,
    startsAt: row.startsAt,
    durationMinutes: row.durationMinutes,
    cancelled: row.state === 'cancelled',
    summary: stage.name ? `${stage.name} · ${title}` : title,
    location: row.mode === 'video' ? row.link : row.place,
    description: row.mode === 'video' ? row.link : null,
    stamp: ctx.clock.now(),
  });
  return { fileName: `${opening.number}-${row.sequence}.ics`, contentType: 'text/calendar', content };
});

/** The Candidacies of `candidacyIds` on which the viewer has submitted their own scorecard (team notes). */
export async function submittedByViewer(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<ReadonlySet<Id>> {
  const me = await linkedPersonOf(ctx);
  if (me === null || candidacyIds.length === 0) return new Set();
  const rows = await ctx.tx.select().from(recruitingScorecard).where(and(
    eq(recruitingScorecard.organizationId, ctx.organization.id),
    eq(recruitingScorecard.evaluatorPersonId, me),
    inArray(recruitingScorecard.candidacyId, [...candidacyIds]),
  ));
  const { states } = await releasedRounds(ctx, await roundsOf(ctx, [...new Set(rows.map(row => row.candidacyId))]));
  return new Set(rows.filter(row => states.get(row.id) === 'submitted').map(row => row.candidacyId));
}
