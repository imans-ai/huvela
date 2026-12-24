import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { cyclesInputs, cyclePopulation } from '../../../../../../areas/performance';

/** GET /api/huvela/ui/performance/cycles/[cycleId]/population — the population of a draft cycle with its hash. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: cyclesInputs.cycleRef,
  operation: cyclePopulation,
});
