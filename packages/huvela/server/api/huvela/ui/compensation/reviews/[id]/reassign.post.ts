import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reassign, compensationReviewsInputs } from '../../../../../../areas/compensation';

/** POST /api/huvela/ui/compensation/reviews/[id]/reassign — another planner for a budget unit, or a row to another unit (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay_reviews.launch',
  input: compensationReviewsInputs.reassignInput,
  operation: reassign,
});
