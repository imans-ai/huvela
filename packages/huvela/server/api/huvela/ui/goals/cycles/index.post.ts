import { cycleInputs, saveCycle } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/goals/cycles — creates a Goal Cycle (send an Idempotency-Key). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.manage',
  input: cycleInputs.saveCycleInput,
  operation: saveCycle,
  status: 201,
});
