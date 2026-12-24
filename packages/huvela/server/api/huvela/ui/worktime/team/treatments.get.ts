import { teamTreatmentQueue, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/team/treatments — the manager's queue of requests and Declared Time waiting. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: treatmentInputSchemas.nothing,
  operation: teamTreatmentQueue,
});
