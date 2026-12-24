/**
 * Processing Registry declarations of operation group `feedback` of the `performance` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `performance.feedback`: Feedback, Feedback Requests with their invitations, and reports to the
 *   moderators (Data Class `performance`; who wrote, received, asked and reported `directory`).
 *   Default basis: legitimate interest; never consent. Retention rule `performance.feedback`:
 *   disposal proposed three years after creation, restricted at the end of the recipient's last
 *   relationship (no Country Pack period yet; listed for specialist validation), and a withdrawn
 *   item 90 days after its withdrawal through the item clock `performance.withdrawn_feedback`. The
 *   export returns what the Person received and gave (withdrawn items marked), asked, was invited
 *   to and reported; the erase handler removes all of it.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseFeedback, exportFeedback } from './records';
import { performanceFeedback, performanceFeedbackInvitation, performanceFeedbackReport, performanceFeedbackRequest } from './schema';
import { FEEDBACK_ACTIVITY } from './signals';

export const privacy = [
  {
    activity: FEEDBACK_ACTIVITY,
    purposeKey: 'huvela.performance.feedback.privacy.feedback',
    dataClasses: ['performance', 'directory'],
    tables: [performanceFeedback, performanceFeedbackRequest, performanceFeedbackInvitation, performanceFeedbackReport],
    legalBasis: 'legitimate_interest',
    retention: 'performance.feedback',
    export: exportFeedback,
    erase: eraseFeedback,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
