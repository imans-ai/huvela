import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { returnSheet, compensationReviewsInputs } from '../../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/team/review-sheets/[sheetId]/return — returns a sheet to its planner (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.plan',
  input: compensationReviewsInputs.returnSheetInput,
  operation: returnSheet,
});
