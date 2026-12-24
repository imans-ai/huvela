import { cancelRequest, requestsInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests/[requestId]/cancel — cancels an approved request that has not started (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.cancelInput,
  operation: cancelRequest,
});
