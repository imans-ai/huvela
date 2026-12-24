import { formalitiesInputs, formalityWorklist } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/formalities — the Formalities still to do in the viewer's population, overdue first. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: formalitiesInputs.worklistQuery,
  operation: formalityWorklist,
});
