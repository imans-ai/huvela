import { defineHuvelaRoute } from '../../../../kernel/http';
import { listReviews, compensationReviewsInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/reviews — the Compensation Reviews the viewer manages. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.listQuery,
  operation: listReviews,
});
