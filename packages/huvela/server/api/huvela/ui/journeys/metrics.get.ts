import { engineInputs, metrics } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/metrics — operational figures of a period. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.view',
  input: engineInputs.metricsQuery,
  operation: metrics,
});
