import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, explanation } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/reviews/[reviewId]/explanation — the Result Explanation, for the Reviewing Manager and HR. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.reviewRef,
  operation: explanation,
});
