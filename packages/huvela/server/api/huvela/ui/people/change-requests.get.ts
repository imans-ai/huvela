import { changeRequestQueue, personalDataInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/change-requests — the queue of Personal Data Change Requests in the viewer's population. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personalDataInputs.queueQuery,
  operation: changeRequestQueue,
});
