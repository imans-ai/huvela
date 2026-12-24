import { planInputs, reassignGoal } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/goals/goals/[goalId]/reassign — another owner or Accountable, with a reason (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.reassignGoalInput,
  operation: reassignGoal,
});
