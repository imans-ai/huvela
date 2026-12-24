import { requestsInputs, setRouting } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/services/routing/[serviceKey] — a Desk Service's ordered routing rules (If-Match once it has some). */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: requestsInputs.routingInput,
  operation: setRouting,
});
