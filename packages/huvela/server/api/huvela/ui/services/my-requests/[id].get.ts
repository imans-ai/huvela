import { myRequest, requestsInputs } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/my-requests/[id] — one of the viewer's Service Requests, through the requester lens. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.requestQuery,
  operation: myRequest,
});
