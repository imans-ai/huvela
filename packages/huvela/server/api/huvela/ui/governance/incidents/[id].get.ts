import { governanceInputs, getIncident } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/incidents/[id] — one incident record. */
export default defineHuvelaRoute({
  permission: 'huvela.governance.view',
  input: governanceInputs.byId,
  operation: getIncident,
});
