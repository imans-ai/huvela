import { engineInputs, board } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/journeys/board — the running Journeys as cards, with the worklists. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.view',
  input: engineInputs.boardQuery,
  operation: board,
});
