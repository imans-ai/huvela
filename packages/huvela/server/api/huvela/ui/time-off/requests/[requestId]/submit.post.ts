import { submitRequest, requestsInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests/[requestId]/submit — sends a draft or a returned request (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.requestQuery,
  operation: submitRequest,
});
