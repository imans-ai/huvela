import { governanceInputs, searchIncidents } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/incidents — the incident records. */
export default defineHuvelaRoute({
  permission: 'huvela.governance.view',
  input: governanceInputs.incidentQuery,
  operation: searchIncidents,
});
