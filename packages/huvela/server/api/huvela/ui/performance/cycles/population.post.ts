import { defineHuvelaRoute } from '../../../../../kernel/http';
import { cyclesInputs, previewPopulation } from '../../../../../areas/performance';

/** POST /api/huvela/ui/performance/cycles/population — previews the population of an eligibility rule (a read with a body). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: cyclesInputs.previewInput,
  operation: previewPopulation,
});
