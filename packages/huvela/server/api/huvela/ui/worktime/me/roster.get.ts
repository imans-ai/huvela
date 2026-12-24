import { defineHuvelaRoute } from '../../../../../kernel/http';
import { myRoster, rostersInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/me/roster — the worker's own days and their Crew's published roster. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: rostersInputs.myRosterQuery,
  operation: myRoster,
});
