import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveReview, compensationReviewsInputs } from '../../../../../areas/compensation';

/** PATCH /api/huvela/ui/compensation/reviews/[id] — revises a draft review (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.reviewChange,
  operation: saveReview,
});
