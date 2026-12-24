import { defineHuvelaRoute } from '../../../../../kernel/http';
import { reviewsInputs, review } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/reviews/[reviewId] — one review as the viewer's role sees it at its stage. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.reviewRef,
  operation: review,
});
