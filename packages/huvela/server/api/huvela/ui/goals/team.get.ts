import { teamGoals, updateInputs } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/goals/team — one row per current report, ordered by what needs action, never by progress. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: updateInputs.cycleQuery,
  operation: teamGoals,
});
