import { myGoals, planInputs } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/goals/mine — the viewer's goals, those they take part in, and what they may draft for. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.myGoalsQuery,
  operation: myGoals,
});
