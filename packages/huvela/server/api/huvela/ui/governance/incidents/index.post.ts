import { governanceInputs, recordIncident } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/governance/incidents — records an incident that affected personal data. */
export default defineHuvelaRoute({
  permission: 'huvela.incidents.manage',
  input: governanceInputs.incidentInput,
  operation: recordIncident,
  status: 201,
});
