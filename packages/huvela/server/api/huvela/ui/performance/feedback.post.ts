import { defineHuvelaRoute } from '../../../../kernel/http';
import { feedbackInputs, sendFeedback } from '../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback — sends a Feedback, or the answer to an invitation (send an idempotency key). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.sendInput,
  operation: sendFeedback,
  status: 201,
});
