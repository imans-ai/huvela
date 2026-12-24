import { engineInputs, cancelJourney } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/journeys/cancel — cancels a Journey, with reversal. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.manage',
  input: engineInputs.cancelInput,
  operation: cancelJourney,
});
