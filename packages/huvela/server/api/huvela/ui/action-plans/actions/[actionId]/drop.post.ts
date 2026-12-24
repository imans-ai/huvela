import { actionPlansInputs, dropAction } from '../../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/action-plans/actions/[actionId]/drop — drops an open action with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.dropInput,
  operation: dropAction,
});
