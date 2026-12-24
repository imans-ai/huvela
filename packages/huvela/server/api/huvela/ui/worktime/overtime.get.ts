import { defineHuvelaRoute } from '../../../../kernel/http';
import { overtimeAuthorisations, resultsInputs } from '../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/overtime — Overtime Authorisations across the specialist's population. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: resultsInputs.timeOvertimeQuery,
  operation: overtimeAuthorisations,
});
