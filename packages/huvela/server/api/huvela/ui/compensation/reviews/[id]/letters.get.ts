import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewLetters, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/reviews/[id]/letters — the letters of a review. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.idOnly,
  operation: reviewLetters,
});
