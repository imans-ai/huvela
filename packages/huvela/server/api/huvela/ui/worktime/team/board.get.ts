import { defineHuvelaRoute } from '../../../../../kernel/http';
import { teamBoard, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/team/board — the manager's board of current reports for today. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: resultsInputs.boardQuery,
  operation: teamBoard,
});
