import { hiringInputs, teamHiring } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/hiring/team — the manager's incoming reports, once their cases are released. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: hiringInputs.nothing,
  operation: teamHiring,
});
