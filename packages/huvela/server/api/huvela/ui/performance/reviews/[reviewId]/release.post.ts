import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, releaseReview } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/reviews/[reviewId]/release — releases a ready review (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.releaseInput,
  operation: releaseReview,
});
