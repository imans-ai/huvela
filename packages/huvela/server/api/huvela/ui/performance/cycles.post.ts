import { defineHuvelaRoute } from '../../../../kernel/http';
import { cyclesInputs, saveCycleDraft } from '../../../../areas/performance';

/** POST /api/huvela/ui/performance/cycles — creates a draft cycle. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: cyclesInputs.cycleDraftInput,
  operation: saveCycleDraft,
  status: 201,
});
