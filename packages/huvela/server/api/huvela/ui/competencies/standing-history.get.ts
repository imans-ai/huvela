import { defineHuvelaRoute } from '../../../../kernel/http';
import { standingHistory, competenciesInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/standing-history — the assessed levels of one competency of a relationship over time. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: competenciesInputs.historyQuery,
  operation: standingHistory,
});
