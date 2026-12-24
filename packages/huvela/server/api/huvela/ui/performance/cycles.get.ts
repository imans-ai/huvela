import { defineHuvelaRoute } from '../../../../kernel/http';
import { cyclesInputs, cycles } from '../../../../areas/performance';

/** GET /api/huvela/ui/performance/cycles — every Review Cycle with its counts. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.view',
  input: cyclesInputs.nothing,
  operation: cycles,
});
