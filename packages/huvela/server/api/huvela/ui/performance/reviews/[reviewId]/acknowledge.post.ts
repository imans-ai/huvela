import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, acknowledgeResult } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/reviews/[reviewId]/acknowledge — the reviewee acknowledges the Result Document. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.acknowledgeInput,
  operation: acknowledgeResult,
});
