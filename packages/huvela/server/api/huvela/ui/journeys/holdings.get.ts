import { engineInputs, holdings } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/holdings — what a relationship holds, from every Holdings source. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.view',
  input: engineInputs.holdingsQuery,
  operation: holdings,
});
