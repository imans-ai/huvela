import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { submitSheet, compensationReviewsInputs } from '../../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/team/review-sheets/[sheetId]/submit — submits a Planner Sheet upward (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.plan',
  input: compensationReviewsInputs.sheetInput,
  operation: submitSheet,
});
