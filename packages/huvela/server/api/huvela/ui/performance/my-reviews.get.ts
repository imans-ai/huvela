import { defineHuvelaRoute } from '../../../../kernel/http';
import { reviewsInputs, myReviews } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/my-reviews — the viewer's own reviews. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.nothing,
  operation: myReviews,
});
