import { changeRequestDetail, personalDataInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/change-requests/[requestId] — one request beside the data in force. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personalDataInputs.requestRef,
  operation: changeRequestDetail,
});
