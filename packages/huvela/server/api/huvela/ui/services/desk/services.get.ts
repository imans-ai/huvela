import { intakeServices, requestsInputs } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/desk/services — the Desk Services an agent may take a request for, with their forms. */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.intakeQuery,
  operation: intakeServices,
});
