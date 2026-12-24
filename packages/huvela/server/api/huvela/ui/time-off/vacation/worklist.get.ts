import { programmingWorklist, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/worklist — HR's lists: to program, waiting for the worker, notice to issue. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.worklistQuery,
  operation: programmingWorklist,
});
