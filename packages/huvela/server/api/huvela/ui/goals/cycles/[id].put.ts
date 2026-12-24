import { cycleInputs, saveCycle } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/goals/cycles/[id] — changes a Goal Cycle (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.manage',
  input: cycleInputs.saveCycleInput,
  operation: saveCycle,
});
