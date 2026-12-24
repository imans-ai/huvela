import { myRequests, offerInputs } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/services/my-requests?scope=&cursor= — the viewer's requests from every source, newest first. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: offerInputs.myRequestsQuery,
  operation: myRequests,
});
