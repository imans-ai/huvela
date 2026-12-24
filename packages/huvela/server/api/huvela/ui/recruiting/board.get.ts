import { candidaciesInputs, board } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/board?openingId= — the pipeline of an Opening, by stage. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.byOpening,
  operation: board,
});
