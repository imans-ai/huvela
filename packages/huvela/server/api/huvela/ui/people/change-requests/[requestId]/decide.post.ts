import { decideChangeRequest, personalDataInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/change-requests/[requestId]/decide — approve, reject or return a request (send `If-Match` with its version). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personalDataInputs.decideInput,
  operation: decideChangeRequest,
});
