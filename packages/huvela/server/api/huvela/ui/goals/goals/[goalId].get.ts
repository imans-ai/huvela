import { goal, planInputs } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/goals/goals/[goalId] — the shared detail of one goal, in the viewer's projection. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.goalIdInput,
  operation: goal,
});
