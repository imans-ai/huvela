import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { publishRoster, rostersInputs } from '../../../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/rosters/[rosterId]/publish — publishes the draft as the next Roster Version (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.rosters.publish',
  input: rostersInputs.publishInput,
  operation: publishRoster,
});
