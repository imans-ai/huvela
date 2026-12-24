import { defineHuvelaRoute } from '../../../../../kernel/http';
import { feedbackInputs, myFeedback } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/feedback/mine — the viewer's own Feedback, received and given (`from`, `to`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.periodInput,
  operation: myFeedback,
});
