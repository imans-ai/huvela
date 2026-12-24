import { defineHuvelaRoute } from '../../../../../kernel/http';
import { overtimeAuthorisations, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/team/overtime — the current reports' Overtime Authorisations. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: resultsInputs.teamOvertimeQuery,
  operation: overtimeAuthorisations,
});
