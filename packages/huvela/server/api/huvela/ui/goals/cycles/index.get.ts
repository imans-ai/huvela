import { cycleInputs, cycles } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/goals/cycles — every Goal Cycle, the latest first, with its phase today. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: cycleInputs.emptyQuery,
  operation: cycles,
});
