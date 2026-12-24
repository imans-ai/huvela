import { engineInputs, myJourneys } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/mine — my Journeys, as their subject or a role holder. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: engineInputs.nothing,
  operation: myJourneys,
});
