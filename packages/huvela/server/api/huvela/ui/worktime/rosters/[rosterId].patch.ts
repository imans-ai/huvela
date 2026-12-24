import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveRoster, rostersInputs } from '../../../../../areas/worktime';

/** PATCH /api/huvela/ui/worktime/rosters/[rosterId] — replaces the roster's draft (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.rosters.plan',
  input: rostersInputs.saveRosterInput,
  operation: saveRoster,
});
