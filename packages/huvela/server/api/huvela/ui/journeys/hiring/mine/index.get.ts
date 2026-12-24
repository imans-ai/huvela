import { hiringInputs, myHiring } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/journeys/hiring/mine — the hire's own case, for My hiring. */
export default defineHuvelaRoute({
  permission: 'huvela.hiring.participate',
  input: hiringInputs.nothing,
  operation: myHiring,
});
