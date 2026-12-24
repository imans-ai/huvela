import { deskRequests, requestsInputs } from '../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/services/desk/requests?view= — the requests the viewer reads as a Desk Agent: open, or with Replies to tell. */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.deskListQuery,
  operation: deskRequests,
});
