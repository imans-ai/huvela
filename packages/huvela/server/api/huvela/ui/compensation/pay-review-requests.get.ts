import { defineHuvelaRoute } from '../../../../kernel/http';
import { reviewRequests, compensationReviewsInputs } from '../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/pay-review-requests — the Pay-review Requests the viewer reaches (`?states=requested`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.requestQuery,
  operation: reviewRequests,
});
