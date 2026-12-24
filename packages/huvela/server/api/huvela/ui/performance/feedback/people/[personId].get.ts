import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { feedbackInputs, feedbackFor } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/feedback/people/[personId] — one Person's Feedback as the viewer may read it (`from`, `to`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.feedbackForInput,
  operation: feedbackFor,
});
