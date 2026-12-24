import { teamTimeOff, requestsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/team — who of the manager's reports is away in a range, and the requests that wait. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: requestsInputs.teamQuery,
  operation: teamTimeOff,
});
