import { actionPlansInputs, myActions } from '../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/action-plans/mine — the viewer's own actions on plans that are no longer drafts. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: actionPlansInputs.empty,
  operation: myActions,
});
