import { editGoal, planInputs } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/goals/goals/[goalId] — edits a goal's definition (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.editGoalInput,
  operation: editGoal,
});
