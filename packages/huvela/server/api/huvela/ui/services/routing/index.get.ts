import { requestsInputs, serviceRouting } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/routing — every Desk Service's routing rules, and what a rule may name. */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: requestsInputs.routingQuery,
  operation: serviceRouting,
});
