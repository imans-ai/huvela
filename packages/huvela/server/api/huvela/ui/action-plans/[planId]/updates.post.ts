import { actionPlansInputs, recordPlanUpdate } from '../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/action-plans/[planId]/updates — records a Plan Update (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.updateInput,
  operation: recordPlanUpdate,
  status: 201,
});
