import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { reviewsInputs, submitConclusion } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/reviews/[reviewId]/conclusion — the Reviewing Manager's Conclusion (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: reviewsInputs.conclusionInput,
  operation: submitConclusion,
});
