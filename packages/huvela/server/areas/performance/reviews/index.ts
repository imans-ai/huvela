/**
 * Operation group `reviews` of the `performance` area, server side (ADR 0100, ADR 0102, ADR 0104;
 * build order item 2): one Performance Review, its self and manager forms over identified
 * Collections, the Conclusion and its approval, release with the Result Document and the Competency
 * Assessments, acknowledgement and history. Re-exported by the area's entry point.
 *
 * - Commands: `saveAnswers`, `submitForm`, `reopenSubmission`, `returnSubmission` (HR),
 *   `submitConclusion`, `releaseReview`, `releaseCycle` (HR), `acknowledgeResult`,
 *   `declineAcknowledgement`.
 * - Queries: `form`, `review` (the `ReviewView` projected by role, stage and template), `explanation`,
 *   `myWork`, `myReviews`, `teamReviews`, `history`.
 * - `PerformanceResults`: released bands, Result Uses and scoped Talent Placements.
 *
 * Hidden: Collections and Admissions, the scoring algorithm and the Explanation, the projection of
 * every read, revisions, the release transaction, the Reviewing Manager's Involvement Rule.
 */
export { CONTEST_WINDOW_DAYS, REVIEWING_MANAGER_CLASSES, raterMembers, reviewingManagerMembers } from './access';
export { registerPerformanceSpine } from './registration';
export { CONCLUSION_REQUEST_TYPE, conclusionRequestType, submitConclusion } from './conclusion';
export type { ConclusionResult, SubmitConclusionInput } from './conclusion';
export { REVIEW_PARTS, REVIEW_ROLES, projectReview } from './domain/projection';
export type { ProjectionFacts, ReviewPart, ReviewRole } from './domain/projection';
export type { ReleasedContent } from './domain/result';
export { SCORE_ALGORITHM, classify, computeResult, recompute } from './domain/score';
export type { Explanation, ScoringInput } from './domain/score';
export { contestDecided, contestOpened, resultSuperseded, reviewReleased } from './events';
export { TERMINAL_RATER_STATES, form, reopenSubmission, returnSubmission, saveAnswers, submitForm } from './forms';
export type { FormScreen, Submitted } from './forms';
export { explanation, history, myReviews, myWork, review, teamReviews } from './reads';
export type { AnswerBlock, HistoryEntry, LabelView, MyReviewRow, ReviewView, TeamReviewRow, WorkItem } from './reads';
export {
  ACKNOWLEDGEMENT_DAYS, RESULT_DOCUMENT_TYPE, acknowledgeResult, declineAcknowledgement, releaseCycle, releaseReview,
} from './release';
export type { Released } from './release';
export type { PerformanceResults, ResultUseInput } from './ports';
export { CONTEST_DECIDE, RESULTS_AMEND, RESULTS_READ, performanceResults, recordUse, releasedResults, resultDocument, talentPlacements } from './results';
export { amendResult, contestEvidenceAuthorizer, contestEvidenceKind, contestRequestType, contestResult, decideContest, resultVersionsStream } from './contest';
export { RATER_STATES } from './schema';
export type { RaterState } from './schema';
export { reviewDocumentAuthorizer } from './documents';
export * as reviewsInputs from './inputs';
export { openCalibrationChange } from './release';
export { acknowledgeNotice, confirmRaters, declineRating, nomineeOptions, proposeRaters, removeRater } from './raters';
export { registerRaterWork } from './registration';
export { poolRelations } from './domain/pooling';
export { redactComment } from './anonymous';
export { refreshGoalsSnapshot } from './refresh-goals';
export { distributions } from './distributions';
export type { DistributionScope, Distributions } from './distributions';
