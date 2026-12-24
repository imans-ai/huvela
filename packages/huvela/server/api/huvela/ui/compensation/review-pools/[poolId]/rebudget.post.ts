import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { rebudget, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/review-pools/[poolId]/rebudget — changes a pool's authorised amount (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.launch',
  input: compensationReviewsInputs.rebudgetInput,
  operation: rebudget,
});
