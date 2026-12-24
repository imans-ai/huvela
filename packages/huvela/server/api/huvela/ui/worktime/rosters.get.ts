import { defineHuvelaRoute } from '../../../../kernel/http';
import { rosters, rostersInputs } from '../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/rosters — the rosters with members the planner reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.rosters.plan',
  input: rostersInputs.rostersQuery,
  operation: rosters,
});
