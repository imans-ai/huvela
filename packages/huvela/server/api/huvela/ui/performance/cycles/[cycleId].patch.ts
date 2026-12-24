import { defineHuvelaRoute } from '../../../../../kernel/http';
import { cyclesInputs, saveCycleDraft } from '../../../../../areas/performance';

/** PATCH /api/huvela/ui/performance/cycles/[cycleId] — replaces a draft cycle (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.manage',
  input: cyclesInputs.cycleDraftChange,
  operation: saveCycleDraft,
});
