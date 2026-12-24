/**
 * Operation group `evaluation` of the `recruiting` area, server side (ADR 0074), re-exported by the
 * area's entry point.
 *
 * Commands: `saveInterviewKit` (`huvela.recruiting.configure`); `scheduleInterview`,
 * `rescheduleInterview`, `cancelInterview`, `requestScorecards` (`huvela.recruiting.manage` inside a
 * Grant over the Opening); `recordInterviewOutcome` (also an interviewer of the Interview);
 * `saveScorecardDraft`, `submitScorecard` (the evaluator, or staff who run the selection typing in a
 * paper scorecard `onBehalf`); `closeRound` (the lead recruiter); `decide` (the holder of the
 * Opening's decision right).
 *
 * Queries: `evaluationOf` (a Candidacy's interviews, rounds, scorecards and Decisions in the
 * viewer's role), `myInterviews` and `myScorecards` (the interviewer's lens), `scorecardForm`,
 * `interviewCalendarFile` (the `.ics`), `interviewKits`.
 *
 * Port: `registerAvailability` (`recruiting.availability`, answered by `time-off`; absent: `unknown`).
 *
 * Hidden: the kit as a questionnaire definition and its Collection per version; admissions about
 * the round; independence (`scorecardSight`) and the release; the engine's class check of every
 * answer read; the decision right and the current Decision; the calendar UID and sequence; adding
 * interviewers to the hiring team; the scorecards answered outside `submitScorecard`.
 */
export {
  COMMENT_ITEM, DECIDER_ROLES, DECISION_OUTCOMES, DECISION_RIGHTS, INTERVIEW_MODES, INTERVIEW_STATES, KIT_QUESTION_KINDS, NO_SHOW_PARTIES, RATING_MAX, RATING_MIN,
  RECOMMENDATIONS, RECOMMENDATION_ITEM, ROUND_STATES, SCORECARD_STATES, calendarFile, decisionStatus, deciderRole, kitDefinition, kitQuestions, roundReleased,
  scorecardSight,
} from './domain/model';
export type {
  DecisionOutcome, DecisionRight, DecisionStatus, DeciderRole, InterviewMode, InterviewState, KitQuestion, KitQuestionInput, NoShowParty, Recommendation, RoundState,
  ScorecardSight, ScorecardState,
} from './domain/model';
export { interviewKits, saveInterviewKit, writeInterviewKit } from './kits';
export { bindInterviewKit } from './bindings';
export type { InterviewKitInput, InterviewKitView } from './kits';
export { cancelInterview, recordInterviewOutcome, rescheduleInterview, scheduleInterview, writeInterview } from './interviews';
export type { InterviewResult, ScheduleInterviewInput, WhenAndWhere } from './interviews';
export { closeRound, requestScorecards, saveScorecardDraft, submitScorecard, writeScorecardRequest } from './scorecards';
export type { RequestScorecardsInput, RoundResult, ScorecardResult, SubmitScorecardInput } from './scorecards';
export { decide } from './decisions';
export type { DecideInput, DecisionResult } from './decisions';
export { evaluationOf, interviewCalendarFile, myInterviews, myScorecards, recruitingInterviews, scorecardForm } from './reads';
export type {
  CalendarFileView, CandidateLabel, DecisionView, EvaluationAction, EvaluationView, InterviewAction, InterviewView, KitQuestionView, MyInterview, MyScorecard, RatingValue,
  RoundAction, RoundView, ScorecardContent, ScorecardForm, ScorecardView,
} from './reads';
export { decisionKind, evaluationRoundKind, interviewKind, interviewKitKind, scorecardKind } from './kinds';
export { registerEvaluation } from './registration';
export * as evaluationInputs from './inputs';
export { assessmentsOf, configureAssessmentProvider, recordAssessment } from './assessments';
