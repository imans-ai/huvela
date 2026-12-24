import { defineHuvelaRoute } from '../../../../../kernel/http';
import { roster, rostersInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/rosters/[rosterId] — the roster's grid: draft and version in force for the members the planner reaches. */
export default defineHuvelaRoute({
  permission: 'huvela.rosters.plan',
  input: rostersInputs.rosterQuery,
  operation: roster,
});
