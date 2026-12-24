import { actionPlansInputs, plans } from '../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/action-plans — the shared view: every plan the viewer reaches, with the summaries of other areas' actions. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.plansQuery,
  operation: plans,
});
