import { defineHuvelaRoute } from '../../../../../kernel/http';
import { myDay, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/me/day — one of the worker's own days, with its Expected Day. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: resultsInputs.myDayQuery,
  operation: myDay,
});
