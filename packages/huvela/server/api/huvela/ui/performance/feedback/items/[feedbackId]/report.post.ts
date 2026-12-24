import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { feedbackInputs, reportFeedback } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback/items/[feedbackId]/report — the recipient or a manager who reads it reports it. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.reportInput,
  operation: reportFeedback,
});
