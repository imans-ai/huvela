import { deskRequest, requestsInputs } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/services/desk/requests/[id] — one Service Request through the Desk lens. */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.requestQuery,
  operation: deskRequest,
});
