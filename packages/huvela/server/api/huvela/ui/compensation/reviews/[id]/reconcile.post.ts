import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reconcileReview, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews/[id]/reconcile — lists what changed in the population since launch. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.manage',
  input: compensationReviewsInputs.idOnly,
  operation: reconcileReview,
});
