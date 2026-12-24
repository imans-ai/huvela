import { defineHuvelaRoute } from '../../../../../kernel/http';
import { feedbackInputs, requestFeedback } from '../../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback/requests — asks colleagues for Feedback (send an idempotency key). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.requestInput,
  operation: requestFeedback,
  status: 201,
});
