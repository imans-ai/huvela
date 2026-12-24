import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { closeReview, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews/[id]/close — closes a settled review (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.launch',
  input: compensationReviewsInputs.idOnly,
  operation: closeReview,
});
