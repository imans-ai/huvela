import { defineHuvelaRoute } from '../../../../../kernel/http';
import { feedbackInputs, counts } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/feedback/counts — HR's counts of a period (`from`, `to`), withheld below five people. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.view',
  input: feedbackInputs.countsInput,
  operation: counts,
});
