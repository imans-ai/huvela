import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveReview, compensationReviewsInputs } from '../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews — creates a draft review with its planning hierarchy. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.reviewInput,
  operation: saveReview,
});
