import { activateGoal, planInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/goals/goals/[goalId]/activate — a draft becomes active where the cycle asks for no approval (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.goalIdInput,
  operation: activateGoal,
});
