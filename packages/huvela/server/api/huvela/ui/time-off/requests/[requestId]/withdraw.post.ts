import { withdrawRequest, requestsInputs } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/requests/[requestId]/withdraw — takes a request back (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.withdrawInput,
  operation: withdrawRequest,
});
