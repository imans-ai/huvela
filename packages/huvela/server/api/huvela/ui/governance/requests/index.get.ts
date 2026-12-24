import { governanceInputs, searchRequests } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/requests — the data-subject requests the viewer may see. */
export default defineHuvelaRoute({
  permission: 'huvela.governance.view',
  input: governanceInputs.requestQuery,
  operation: searchRequests,
});
