import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { markCommunicated, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/team/review-rows/communicate — marks outcomes communicated, which releases them. */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.plan',
  input: compensationReviewsInputs.communicateInput,
  operation: markCommunicated,
});
