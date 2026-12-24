import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewRows, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/reviews/[id]/rows — the rows of a review the viewer reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.idOnly,
  operation: reviewRows,
});
