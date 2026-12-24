import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getReview, compensationReviewsInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/reviews/[id] — one review with its hierarchy, pools, packages and reconciliation items. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.idOnly,
  operation: getReview,
});
