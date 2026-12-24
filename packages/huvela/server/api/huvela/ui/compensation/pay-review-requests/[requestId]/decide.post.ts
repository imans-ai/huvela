import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { convertReviewRequest, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/pay-review-requests/[requestId]/decide — converts or declines a request (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.decideRequestInput,
  operation: convertReviewRequest,
});
