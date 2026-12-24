import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { cancelReview, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews/[id]/cancel — cancels a review before any row landed (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.launch',
  input: compensationReviewsInputs.cancelInput,
  operation: cancelReview,
});
