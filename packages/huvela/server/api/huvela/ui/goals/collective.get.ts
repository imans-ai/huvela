import { collectiveGoals, planInputs } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/goals/collective — the Organization's and units' goals of a cycle. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: planInputs.collectiveGoalsQuery,
  operation: collectiveGoals,
});
