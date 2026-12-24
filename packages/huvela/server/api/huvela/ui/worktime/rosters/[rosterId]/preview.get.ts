import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { previewPublication, rostersInputs } from '../../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/rosters/[rosterId]/preview — what publishing the draft would change and the findings of the checks. */
export default defineHuvelaRoute({
  permission: 'huvela.rosters.publish',
  input: rostersInputs.rosterQuery,
  operation: previewPublication,
});
