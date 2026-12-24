import { governanceInputs, openRequest } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/governance/requests — registers a data-subject request. */
export default defineHuvelaRoute({
  permission: 'huvela.requests.manage',
  input: governanceInputs.requestInput,
  operation: openRequest,
  status: 201,
});
