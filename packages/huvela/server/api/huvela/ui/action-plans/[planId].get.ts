import { actionPlansInputs, plan } from '../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/action-plans/[planId] — one plan as the viewer reaches it (an action owner gets the summary and their own actions). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.planQuery,
  operation: plan,
});
