import { requestRemoval, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access/removal — requests the removal of an access for an instant. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.fulfil',
  input: workAccessInputs.removalInput,
  operation: requestRemoval,
});
