import { defineHuvelaRoute } from '../../../../kernel/http';
import { dayResult, resultsInputs } from '../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/day — one day of one relationship, for a time specialist. */
export default defineHuvelaRoute({
  permission: 'huvela.time.view',
  input: resultsInputs.reportDayQuery,
  operation: dayResult,
});
