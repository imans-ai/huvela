import { engineInputs, teamJourneys } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/team — the Journeys of my reports. */
export default defineHuvelaRoute({
  permission: 'huvela.team.use',
  input: engineInputs.nothing,
  operation: teamJourneys,
});
