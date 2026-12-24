import { myWorkAccess, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/assets/work-access/mine — my own Work Access. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: workAccessInputs.nothing,
  operation: myWorkAccess,
});
