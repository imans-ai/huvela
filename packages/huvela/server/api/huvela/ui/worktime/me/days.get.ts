import { defineHuvelaRoute } from '../../../../../kernel/http';
import { myDays, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/me/days — the worker's own days of a range (default: the last fourteen). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: resultsInputs.rangeQuery,
  operation: myDays,
});
