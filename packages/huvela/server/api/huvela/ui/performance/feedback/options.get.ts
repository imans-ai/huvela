import { defineHuvelaRoute } from '../../../../../kernel/http';
import { feedbackInputs, feedbackOptions } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/feedback/options — the frameworks, visibilities and Competencies the composer offers. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.nothing,
  operation: feedbackOptions,
});
