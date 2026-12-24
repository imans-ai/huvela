import { engineInputs, journey } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/[id] — one Journey. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.view',
  input: engineInputs.byId,
  operation: journey,
});
