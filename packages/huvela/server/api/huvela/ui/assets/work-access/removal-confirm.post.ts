import { confirmRemoval, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access/removal-confirm — confirms that an access was removed. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.fulfil',
  input: workAccessInputs.confirmRemovalInput,
  operation: confirmRemoval,
});
