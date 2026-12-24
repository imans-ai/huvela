import { cancelGoal, planInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/goals/goals/[goalId]/cancel — cancels a goal with a reason (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.cancelGoalInput,
  operation: cancelGoal,
});
