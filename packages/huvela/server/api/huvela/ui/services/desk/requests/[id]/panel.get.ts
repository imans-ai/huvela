import { deskInputs, requesterPanel } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/services/desk/requests/[id]/panel — the requester panel beside a request the agent reads. */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: deskInputs.requestPartQuery,
  operation: requesterPanel,
});
