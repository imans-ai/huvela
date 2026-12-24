/**
 * Operation group `feedback` of the `performance` area, client side, re-exported by the area's
 * client entry (`app/areas/performance/index.ts`). Never imports `server/`; the wire types mirror
 * its routes (`types.ts`).
 *
 * - Reads: `useFeedback` (the viewer's own), `useFeedbackFor(personId)` (a report's, as their
 *   manager today), `useFeedbackRequests`, `useFeedbackOptions`, `useFeedbackRecipient(personId)`,
 *   `useModerationQueue`, `useFeedbackCounts(period)`.
 * - Commands: `useFeedbackSend` (send, request), `useFeedbackCommands(feedbackId)` (edit, open,
 *   withdraw, archive, report), `useDeclineInvitation(invitationId)`, `useModerate(itemId)`.
 * - Components: `FeedbackSection` (For me › Growth), `TeamFeedbackSection` (My team › Growth),
 *   `FeedbackCard`, `FeedbackComposer`, `FeedbackRequestForm`.
 * - Pure helpers: `partsOf`, `splitReceived`, `bodyToSend`, `draftProblem`, `audienceOf`, `textIn`.
 * - The Growth pages' sections (`registerGrowthSection`, order 10): Feedback in For me › Growth and
 *   the requests about reports in My team › Growth.
 */
import { registerGrowthSection } from '../meetings';
import FeedbackSection from './FeedbackSection.vue';
import TeamFeedbackSection from './TeamFeedbackSection.vue';

registerGrowthSection({ lens: 'me', id: 'performance.feedback', order: 10, component: FeedbackSection });
registerGrowthSection({ lens: 'team', id: 'performance.feedback', order: 10, component: TeamFeedbackSection });

export { audienceOf, bodyToSend, draftProblem, partsOf, splitReceived, textIn } from './model';
export {
  useDeclineInvitation, useFeedback, useFeedbackCommands, useFeedbackCounts, useFeedbackFor, useFeedbackOptions, useFeedbackRecipient, useFeedbackRequests,
  useFeedbackSend, useModerate, useModerationQueue,
} from './queries';
export { FEEDBACK_FRAMEWORKS, FEEDBACK_VISIBILITIES, FRAMEWORK_PARTS, MODERATION_OUTCOMES, REPORT_REASONS } from './types';
export type {
  FeedbackCounts, FeedbackFramework, FeedbackItem, FeedbackView, FeedbackVisibility, InvitedView, ModerationItem, ModerationOutcome, ModerationQueue, MyRequests,
  RecipientView, ReportReason, RequestView,
} from './types';
export { default as FeedbackCard } from './FeedbackCard.vue';
export { default as FeedbackComposer } from './FeedbackComposer.vue';
export { default as FeedbackRequestForm } from './FeedbackRequestForm.vue';
export { default as FeedbackSection } from './FeedbackSection.vue';
export { default as TeamFeedbackSection } from './TeamFeedbackSection.vue';
