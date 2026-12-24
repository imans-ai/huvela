import { defineHuvelaRoute } from '../../../../../kernel/http';
import { overtimeAuthorisations, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/me/overtime — the worker's own Overtime Authorisations. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: resultsInputs.myOvertimeQuery,
  operation: overtimeAuthorisations,
});
