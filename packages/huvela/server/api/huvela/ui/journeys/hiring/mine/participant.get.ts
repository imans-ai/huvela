import { hiringInputs, hiringParticipant } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/hiring/mine/participant — whom My hiring serves, or nothing. */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.participate',
  input: hiringInputs.nothing,
  operation: hiringParticipant,
});
