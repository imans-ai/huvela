import { governanceInputs, closeIncident } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/incidents/[id]/close — closes an incident record (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.incidents.manage',
  input: governanceInputs.byId,
  operation: closeIncident,
});
