import { historyInputs, reportHistory } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/team/[relationshipId]/history — the history of one report, as their manager sees it. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: historyInputs.reportHistoryQuery,
  operation: reportHistory,
});
