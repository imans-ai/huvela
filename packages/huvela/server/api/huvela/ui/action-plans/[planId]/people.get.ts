import { actionOwners, actionPlansInputs } from '../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/action-plans/[planId]/people — people matching `text`, to own an action (whoever manages the plan). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.ownerSearch,
  operation: actionOwners,
});
