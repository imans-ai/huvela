import { actionPlansInputs, rescheduleAction } from '../../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/action-plans/actions/[actionId]/reschedule — moves an action's due date (send `If-Match` with the action's version). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.rescheduleInput,
  operation: rescheduleAction,
});
