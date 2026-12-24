import { assign, requestsInputs } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk/requests/[id]/assign — a Desk Lead gives a request to an agent, or to nobody (If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.assignInput,
  operation: assign,
});
