import { claimAccess, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access/claim — takes an access line in the queue. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.fulfil',
  input: workAccessInputs.claimInput,
  operation: claimAccess,
});
