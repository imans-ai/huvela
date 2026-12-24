import { withdrawChangeRequest, personalDataInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/change-requests/[requestId]/withdraw — the requester withdraws it (send `If-Match` with its version). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: personalDataInputs.requestRef,
  operation: withdrawChangeRequest,
});
