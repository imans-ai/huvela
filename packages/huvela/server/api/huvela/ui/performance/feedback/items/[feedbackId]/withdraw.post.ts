import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { feedbackInputs, withdrawFeedback } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback/items/[feedbackId]/withdraw — the author withdraws it (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.feedbackRef,
  operation: withdrawFeedback,
});
