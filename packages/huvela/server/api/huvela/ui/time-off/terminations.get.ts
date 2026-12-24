import { terminationInputs, terminationWorklist } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/terminations — what a termination did that no longer stands, or could not do, for HR to handle. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: terminationInputs.worklistQuery,
  operation: terminationWorklist,
});
