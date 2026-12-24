import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveRoster, rostersInputs } from '../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/rosters — creates a roster of an Establishment's Crews with its first draft. */
export default defineHuvelaRoute({
  permission: 'huvela.rosters.plan',
  input: rostersInputs.createRosterInput,
  operation: saveRoster,
  status: 201,
});
