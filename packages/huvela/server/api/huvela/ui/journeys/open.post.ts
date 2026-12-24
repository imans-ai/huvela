import { engineInputs, openJourney } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/journeys/open — opens a manual Journey (idempotent on its reference). */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.manage',
  input: engineInputs.openInput,
  operation: openJourney,
});
