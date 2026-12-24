import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { feedbackInputs, feedbackRecipient } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/feedback/recipients/[personId] — who a Feedback would reach: relationships and managers today. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.personRef,
  operation: feedbackRecipient,
});
