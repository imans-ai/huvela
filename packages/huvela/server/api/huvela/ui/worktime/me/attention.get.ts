import { defineHuvelaRoute } from '../../../../../kernel/http';
import { myAttention, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/me/attention — the worker's days that need attention. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: resultsInputs.rangeQuery,
  operation: myAttention,
});
