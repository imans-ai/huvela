import { defineHuvelaRoute } from '../../../../../kernel/http';
import { feedbackInputs, moderationQueue } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/feedback/moderation — the reported Feedback the moderator reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.moderate',
  input: feedbackInputs.nothing,
  operation: moderationQueue,
});
