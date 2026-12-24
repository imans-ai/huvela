/**
 * Operation group `feedback` of the `performance` area, server side:
 * continuous Feedback between colleagues, Feedback Requests, and the
 * moderation of reported items. Re-exported by the area's entry point. Public praise is
 * `recognition`'s, not this.
 *
 * - Commands: `sendFeedback` (also the answer to an invitation), `editFeedback` (until the recipient
 *   first opens it), `withdrawFeedback`, `openFeedback`, `archiveFeedback`, `requestFeedback`,
 *   `declineRequest`, `reportFeedback`, `moderate`.
 * - Queries: `feedbackFor` (one Person's Feedback as the viewer may read it), `myFeedback` (the
 *   viewer's own), `myRequests`,
 *   `moderationQueue`, `counts` (HR: counts only, withheld below five people), `feedbackRecipient`
 *   (who a Feedback would reach, the manager by name), `feedbackOptions`.
 *
 * Hidden: visibility as of the read (the manager of the recipient relationship today, and only
 * them), the edit lock, the frameworks' parts, withdrawal and its 90-day clock, redaction, the
 * expiry of requests, and that no Grant reads any Feedback's content outside moderation.
 */
export { PERFORMANCE_MODERATE } from './common';
export { COUNT_MINIMUM, counts } from './counts';
export type { FeedbackCounts } from './counts';
export {
  ASKED_AS, FEEDBACK_FRAMEWORKS, FEEDBACK_STATES, FEEDBACK_VISIBILITIES, FRAMEWORK_PARTS, INVITATION_STATES, MODERATION_OUTCOMES, REPORT_REASONS,
} from './domain/visibility';
export type {
  AskedAs, FeedbackBody, FeedbackFramework, FeedbackReader, FeedbackState, FeedbackVisibility, InvitationState, ModerationOutcome, ReportReason,
} from './domain/visibility';
export {
  archiveFeedback, editFeedback, feedbackFor, feedbackOptions, feedbackRecipient, myFeedback, openFeedback, sendFeedback, withdrawFeedback,
} from './feedback';
export type { EditFeedbackInput, FeedbackItem, FeedbackOptions, FeedbackView, MyFeedback, RecipientView, SendFeedbackInput } from './feedback';
export { moderate, moderationQueue, reportFeedback } from './moderation';
export type { ModerationItem, ModerationResult } from './moderation';
export { registerFeedback } from './registration';
export { declineRequest, myRequests, requestFeedback } from './requests';
export type { InvitationView, InvitedView, MyRequests, RequestFeedbackInput, RequestView } from './requests';
export * as feedbackInputs from './inputs';
