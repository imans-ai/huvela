import { hiringInputs, hiringCases } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/hiring — the Hiring Cases the viewer reaches, the soonest start first. */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.view',
  input: hiringInputs.casesQuery,
  operation: hiringCases,
});
