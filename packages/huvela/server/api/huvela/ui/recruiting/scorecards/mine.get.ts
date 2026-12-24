import { evaluationInputs, myScorecards } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/scorecards/mine — the scorecards asked of the viewer. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.nothing,
  operation: myScorecards,
});
