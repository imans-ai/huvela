import { governanceInputs, noteIncidentCommunication } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/incidents/[id]/communications — notes a communication made (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.incidents.manage',
  input: governanceInputs.communicationInput,
  operation: noteIncidentCommunication,
});
