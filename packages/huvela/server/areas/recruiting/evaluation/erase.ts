/**
 * The evaluation group's part of the selection record (ADR 0072): its Interviews, scorecards and
 * Decisions belong to the Candidacy's record instance, so the candidacies group's export and erase
 * handlers call these for the Candidacies they handle.
 *
 * - The export lists Interviews, submitted scorecards with their answers and role-only attribution,
 *   and Decisions with their outcome, capacity and rationale.
 * - The erase handler discards the scorecards' responses in the engine (through its disposal
 *   path), then deletes the Decisions, scorecards, rounds and Interviews.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { admissionStatus, discardResponse, recruitmentAnswersForExport } from '../../../kernel/questionnaire';
import { LocalDate } from '../../../kernel/time';
import { recruitingCandidacy } from '../candidacies/schema';
import { currentMembers } from '../openings/openings';
import { recruitingOpeningStage } from '../openings/schema';
import { evaluationRoundKind } from './kinds';
import { contentOf } from './reads';
import {
  recruitingAssessment, recruitingDecision, recruitingEvaluationRound, recruitingInterview, recruitingInterviewKitVersion, recruitingInterviewParticipant, recruitingInterviewRevision, recruitingScorecard,
} from './schema';

const withheld = [
  { category: 'other_people', reason: 'Staff and third-party identities are not part of the candidate’s personal data.' },
  { category: 'candidate_comparisons', reason: 'Comparisons would disclose other candidates’ data.' },
  { category: 'kit_guidance', reason: 'Interviewer instructions are not the candidate’s personal data.' },
  { category: 'answer_keys', reason: 'Scoring anchors and answer keys are reusable evaluation material, not submitted answers.' },
  { category: 'licensed_instrument_items', reason: 'Licensed instrument items are not included in the selection record export.' },
  { category: 'requisition_approval_comments', reason: 'Internal requisition approval comments concern the employer’s authorization, not the candidate.' },
] as const;

/** The evaluation of the Candidacies of `candidacyIds`, by Candidacy, for the data-subject export. */
export async function exportEvaluation(ctx: OperationContext, candidacyIds: readonly Id[]) {
  const of = ctx.organization.id;
  const out = new Map<Id, { interviews: unknown[]; scorecards: unknown[]; decisions: unknown[]; assessments: unknown[]; withheld: typeof withheld }>(candidacyIds.map(id => [id, { interviews: [], scorecards: [], decisions: [], assessments: [], withheld }]));
  if (candidacyIds.length === 0) return out;
  const ids = [...candidacyIds];
  const assessments = await ctx.tx.select({ candidacyId: recruitingAssessment.candidacyId, status: recruitingAssessment.status, documentId: recruitingAssessment.documentId }).from(recruitingAssessment)
    .where(and(eq(recruitingAssessment.organizationId, of), inArray(recruitingAssessment.candidacyId, ids)));
  for (const { candidacyId, ...assessment } of assessments) out.get(candidacyId)?.assessments.push(assessment);
  const interviews = await ctx.tx.select({
    candidacyId: recruitingInterview.candidacyId,
    stage: recruitingOpeningStage.name,
    startsAt: recruitingInterview.startsAt,
    timeZone: recruitingInterview.timeZone,
    durationMinutes: recruitingInterview.durationMinutes,
    mode: recruitingInterview.mode,
    state: recruitingInterview.state,
    noShowParty: recruitingInterview.noShowParty,
  }).from(recruitingInterview)
    .leftJoin(recruitingOpeningStage, and(eq(recruitingOpeningStage.organizationId, recruitingInterview.organizationId), eq(recruitingOpeningStage.id, recruitingInterview.stageId)))
    .where(and(eq(recruitingInterview.organizationId, of), inArray(recruitingInterview.candidacyId, ids)));
  const scorecards = await ctx.tx.select({
    scorecard: recruitingScorecard,
    round: recruitingEvaluationRound,
    kit: recruitingInterviewKitVersion,
    openingId: recruitingCandidacy.openingId,
  }).from(recruitingScorecard)
    .innerJoin(recruitingEvaluationRound, and(eq(recruitingEvaluationRound.organizationId, recruitingScorecard.organizationId), eq(recruitingEvaluationRound.id, recruitingScorecard.roundId)))
    .innerJoin(recruitingInterviewKitVersion, and(eq(recruitingInterviewKitVersion.organizationId, recruitingEvaluationRound.organizationId), eq(recruitingInterviewKitVersion.id, recruitingEvaluationRound.kitVersionId)))
    .innerJoin(recruitingCandidacy, and(eq(recruitingCandidacy.organizationId, recruitingScorecard.organizationId), eq(recruitingCandidacy.id, recruitingScorecard.candidacyId)))
    .where(and(eq(recruitingScorecard.organizationId, of), inArray(recruitingScorecard.candidacyId, ids)));
  const decisions = await ctx.tx.select({
    candidacyId: recruitingDecision.candidacyId,
    outcome: recruitingDecision.outcome,
    decidedAs: recruitingDecision.decidedAs,
    rationale: recruitingDecision.rationale,
    sittingOn: recruitingDecision.sittingOn,
    at: recruitingDecision.at,
  }).from(recruitingDecision).where(and(eq(recruitingDecision.organizationId, of), inArray(recruitingDecision.candidacyId, ids)));
  for (const item of interviews) {
    out.get(item.candidacyId)?.interviews.push({ stage: item.stage, startsAt: item.startsAt, timeZone: item.timeZone, durationMinutes: item.durationMinutes, mode: item.mode, state: item.state, noShowParty: item.noShowParty });
  }
  for (const roundId of new Set(scorecards.map(item => item.round.id))) {
    const cards = scorecards.filter(item => item.round.id === roundId);
    const head = cards[0]!;
    const responses = await recruitmentAnswersForExport(ctx, {
      collectionId: head.kit.collectionId,
      about: { kind: evaluationRoundKind, id: roundId },
      respondentPersonIds: cards.map(item => item.scorecard.evaluatorPersonId),
    });
    for (const { scorecard, round, kit, openingId } of cards) {
      const answers = responses.get(scorecard.evaluatorPersonId);
      if (!answers || scorecard.state === 'waived') continue;
      const members = scorecard.evaluatorRole === null
        ? (await currentMembers(ctx, [openingId], LocalDate.parse(scorecard.createdAt.slice(0, 10)))).filter(member => member.personId === scorecard.evaluatorPersonId)
        : [];
      const evaluatorRole = scorecard.evaluatorRole ?? (members.some(member => member.role === 'hiring_manager') ? 'hiring_manager' : members.some(member => member.role === 'recruiter') ? 'recruiter' : 'interviewer');
      const content = contentOf(kit, round.criterionBindings, answers, null);
      out.get(scorecard.candidacyId)?.scorecards.push({
        evaluatorRole, submittedAt: scorecard.submittedAt,
        ratings: content.answers.filter(item => item.kind === 'rating').map(({ text, value, criterion }) => ({ text, value, criterion: criterion?.name ?? null })),
        comments: content.answers.filter(item => item.kind === 'text' && item.value !== null).map(({ text, value }) => ({ text, value })),
        recommendation: content.recommendation, comment: content.comment,
      });
    }
  }
  for (const item of decisions) {
    out.get(item.candidacyId)?.decisions.push({ outcome: item.outcome, decidedAs: item.decidedAs, rationale: item.rationale, sittingOn: item.sittingOn, at: item.at });
  }
  return out;
}

/** Deletes the evaluation of the Candidacies of `candidacyIds`, the engine's responses about their rounds first. */
export async function eraseEvaluation(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<void> {
  if (candidacyIds.length === 0) return;
  const of = ctx.organization.id;
  const ids = [...candidacyIds];
  const scorecards = await ctx.tx.select({
    id: recruitingScorecard.id,
    roundId: recruitingScorecard.roundId,
    admissionId: recruitingScorecard.admissionId,
    evaluatorPersonId: recruitingScorecard.evaluatorPersonId,
    collectionId: recruitingInterviewKitVersion.collectionId,
  }).from(recruitingScorecard)
    .innerJoin(recruitingEvaluationRound, and(eq(recruitingEvaluationRound.organizationId, recruitingScorecard.organizationId), eq(recruitingEvaluationRound.id, recruitingScorecard.roundId)))
    .innerJoin(recruitingInterviewKitVersion, and(eq(recruitingInterviewKitVersion.organizationId, recruitingEvaluationRound.organizationId), eq(recruitingInterviewKitVersion.id, recruitingEvaluationRound.kitVersionId)))
    .where(and(eq(recruitingScorecard.organizationId, of), inArray(recruitingScorecard.candidacyId, ids)));
  for (const scorecard of scorecards) {
    if ((await admissionStatus(ctx, { admissionId: scorecard.admissionId })).state === 'withdrawn') continue;
    await discardResponse(ctx, {
      collectionId: scorecard.collectionId,
      personId: scorecard.evaluatorPersonId,
      about: { kind: evaluationRoundKind, id: scorecard.roundId },
      reason: 'Selection record erased',
    });
  }
  const interviews = await ctx.tx.select({ id: recruitingInterview.id }).from(recruitingInterview)
    .where(and(eq(recruitingInterview.organizationId, of), inArray(recruitingInterview.candidacyId, ids)));
  const interviewIds = interviews.map(item => item.id);
  await ctx.tx.delete(recruitingDecision).where(and(eq(recruitingDecision.organizationId, of), inArray(recruitingDecision.candidacyId, ids)));
  await ctx.tx.delete(recruitingScorecard).where(and(eq(recruitingScorecard.organizationId, of), inArray(recruitingScorecard.candidacyId, ids)));
  await ctx.tx.delete(recruitingEvaluationRound).where(and(eq(recruitingEvaluationRound.organizationId, of), inArray(recruitingEvaluationRound.candidacyId, ids)));
  if (interviewIds.length > 0) {
    await ctx.tx.delete(recruitingInterviewParticipant).where(and(eq(recruitingInterviewParticipant.organizationId, of), inArray(recruitingInterviewParticipant.interviewId, interviewIds)));
    await ctx.tx.delete(recruitingInterviewRevision).where(and(eq(recruitingInterviewRevision.organizationId, of), inArray(recruitingInterviewRevision.interviewId, interviewIds)));
    await ctx.tx.delete(recruitingInterview).where(and(eq(recruitingInterview.organizationId, of), inArray(recruitingInterview.id, interviewIds)));
  }
}

/** The tables of the evaluation the selection record's declaration covers. */
export const EVALUATION_TABLES = [
  recruitingInterview, recruitingInterviewRevision, recruitingInterviewParticipant, recruitingEvaluationRound, recruitingScorecard, recruitingDecision, recruitingAssessment,
] as const;
