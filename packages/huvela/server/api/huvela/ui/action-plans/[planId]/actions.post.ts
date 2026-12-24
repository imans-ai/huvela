import { actionPlansInputs, addAction } from '../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/action-plans/[planId]/actions — adds an action, backed by a Task (send `If-Match` with the plan's version). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.addActionInput,
  operation: addAction,
  status: 201,
});
