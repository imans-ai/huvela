import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { feedbackInputs, editFeedback } from '../../../../../../areas/performance';

/** PATCH /api/huvela/ui/performance/feedback/items/[feedbackId] — the author edits before it is opened (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.editInput,
  operation: editFeedback,
});
