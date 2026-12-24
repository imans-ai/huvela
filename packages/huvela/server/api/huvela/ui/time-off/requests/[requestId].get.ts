import { requestDetail, requestsInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/requests/[requestId] — one request with its periods, trail and actions. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.requestQuery,
  operation: requestDetail,
});
