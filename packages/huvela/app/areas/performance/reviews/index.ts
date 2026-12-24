/**
 * Operation group `reviews` of the `performance` area, client side, re-exported by the area's
 * client entry (`app/areas/performance/index.ts`). Never imports `server/`; the wire types mirror
 * its routes (`types.ts`).
 *
 * - Reads: `useMyPerformanceWork`, `useMyReviews`, `useTeamReviews`, `useReview(reviewId)`,
 *   `useHistory(personId)`, `useReviewForm(raterId)`.
 * - Commands: `useFormCommands(raterId)` (draft, submit, reopen), `useReviewCommands(reviewId)`
 *   (Conclusion, release, acknowledge, decline), `useReturnSubmission()` (HR).
 * - Components: `ReviewFormRunner` (one section per screen on a phone, autosaved to the server),
 *   `ReviewWorkspace` (one review drawn from the parts the server sent for the viewer's role),
 *   `ResultDocument`, `ReviewStage`.
 * - Pure helpers of the form: `localized`, `progressOf`, `missingItems`, `answersToSend`.
 */
export { NOT_APPLICABLE, answersToSend, commentRequired, itemAnswered, localized, missingItems, progressOf } from './form-model';
export {
  useFormCommands, useHistory, useMyPerformanceWork, useMyReviews, useReturnSubmission, useReview, useReviewCommands, useReviewForm, useTeamReviews,
} from './queries';
export { ACKNOWLEDGEMENTS, CONCLUSION_STATES, DECLINE_REASONS, RATER_STATES, RELATIONS, REVIEW_FLAGS, REVIEW_STATES } from './types';
export type { DeclineReason } from './types';
export type {
  Acknowledgement, AnswerValue, ConclusionState, FormScreen, FormView, HistoryEntry, LabelView, LocalizedText, MyReviewRow, RaterState, ReleasedContent, Relation,
  ReviewFlag, ReviewRole, ReviewState, ReviewView, TeamReviewRow, WorkItem,
} from './types';
export { default as ReviewFormRunner } from './ReviewFormRunner.vue';
export { default as ReviewWorkspace } from './ReviewWorkspace.vue';
export { default as ResultDocument } from './ResultDocument.vue';
export { default as ReviewStage } from './ReviewStage.vue';
