import { actionPlansInputs, closePlan } from '../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/action-plans/[planId]/close — completes the plan, or records that it was not pursued or cancelled (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.closeInput,
  operation: closePlan,
});
