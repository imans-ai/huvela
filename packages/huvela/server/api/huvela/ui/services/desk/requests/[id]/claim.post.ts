import { claim, requestsInputs } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk/requests/[id]/claim — a Desk Agent takes an unassigned request (If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.claimInput,
  operation: claim,
});
