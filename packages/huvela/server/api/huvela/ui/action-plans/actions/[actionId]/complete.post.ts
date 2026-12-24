import { actionPlansInputs, completeAction } from '../../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/action-plans/actions/[actionId]/complete — completes an action, by its owner or the plan's manager (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.actionQuery,
  operation: completeAction,
});
