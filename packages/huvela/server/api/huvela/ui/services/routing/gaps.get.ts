import { requestsInputs, routingGaps } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/routing/gaps — the routing rules whose Desk has no agent covering the people they receive. */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: requestsInputs.routingQuery,
  operation: routingGaps,
});
