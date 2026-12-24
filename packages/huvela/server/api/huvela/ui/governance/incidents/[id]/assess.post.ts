import { governanceInputs, assessIncident } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/incidents/[id]/assess — assesses the risk of an incident (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.incidents.manage',
  input: governanceInputs.assessInput,
  operation: assessIncident,
});
