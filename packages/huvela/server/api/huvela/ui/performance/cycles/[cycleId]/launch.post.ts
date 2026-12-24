import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { cyclesInputs, launchCycle } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/cycles/[cycleId]/launch — launches a draft cycle with the hash of its preview (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: cyclesInputs.launchInput,
  operation: launchCycle,
});
