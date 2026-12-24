import { cycle, cycleInputs } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/goals/cycles/[id] — one Goal Cycle. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: cycleInputs.idInput,
  operation: cycle,
});
