import { goalUpdates, updateInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/goals/goals/[goalId]/updates — the Goal Updates of one goal, as the viewer sees it. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: updateInputs.goalIdInput,
  operation: goalUpdates,
});
