import { chainsInputs, leavingReports } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/leaving-reports — the viewer's reports whose last day is ahead. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: chainsInputs.leavingQuery,
  operation: leavingReports,
});
