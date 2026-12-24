import { evaluationInputs, scorecardForm } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/scorecards/[id] — one scorecard to fill. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: evaluationInputs.byId,
  operation: scorecardForm,
});
