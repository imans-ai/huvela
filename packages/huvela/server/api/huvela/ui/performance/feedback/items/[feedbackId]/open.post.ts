import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { feedbackInputs, openFeedback } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback/items/[feedbackId]/open — the recipient opens a Feedback. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.feedbackRef,
  operation: openFeedback,
});
