import { defineHuvelaRoute } from '../../../../../../../kernel/http';
import { feedbackInputs, archiveFeedback } from '../../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback/items/[feedbackId]/archive — the recipient archives it, or brings it back. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.archiveInput,
  operation: archiveFeedback,
});
