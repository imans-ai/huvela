import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { worksheet, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/team/reviews/[reviewId] — the planner's worksheet. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.plan',
  input: compensationReviewsInputs.worksheetQuery,
  operation: worksheet,
});
