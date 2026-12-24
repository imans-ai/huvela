import { actionPlansInputs, activatePlan } from '../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/action-plans/[planId]/activate — activates a draft after its Origin Kind's guard (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.planQuery,
  operation: activatePlan,
});
