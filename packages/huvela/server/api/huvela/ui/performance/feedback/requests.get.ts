import { defineHuvelaRoute } from '../../../../../kernel/http';
import { feedbackInputs, myRequests } from '../../../../../areas/performance';

/** GET /api/huvela/ui/performance/feedback/requests — the requests the viewer made and the invitations addressed to them. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: feedbackInputs.nothing,
  operation: myRequests,
});
