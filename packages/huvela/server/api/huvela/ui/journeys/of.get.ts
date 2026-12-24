import { engineInputs, journeysOf } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/of — the Journeys of a Person (the Person Record tab). */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.view',
  input: engineInputs.journeysOfQuery,
  operation: journeysOf,
});
