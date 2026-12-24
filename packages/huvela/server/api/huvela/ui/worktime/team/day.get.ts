import { defineHuvelaRoute } from '../../../../../kernel/http';
import { reportDay, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/team/day — one day of a current report. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: resultsInputs.reportDayQuery,
  operation: reportDay,
});
