import { cancel, requestsInputs } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/services/my-requests/[id]/cancel — the requester cancels before resolution (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.myCancelInput,
  operation: cancel,
});
