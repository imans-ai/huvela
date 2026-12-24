import { reportRemovalFailed, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access/removal-failed — records that a removal failed. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.fulfil',
  input: workAccessInputs.removalFailedInput,
  operation: reportRemovalFailed,
});
