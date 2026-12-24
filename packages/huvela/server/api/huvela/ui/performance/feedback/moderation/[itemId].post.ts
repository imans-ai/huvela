import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { feedbackInputs, moderate } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/feedback/moderation/[itemId] — decides a reported Feedback. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.moderate',
  input: feedbackInputs.moderateInput,
  operation: moderate,
});
