import { defineHuvelaRoute } from '../../../../../kernel/http';
import { teamAttention, resultsInputs } from '../../../../../areas/worktime';

/** GET /api/huvela/ui/worktime/team/attention — the current reports' days that need attention. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: resultsInputs.attentionQuery,
  operation: teamAttention,
});
