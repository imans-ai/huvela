import { activate, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access/activate — confirms that an access exists. */
export default defineHuvelaRoute({
  permission: 'huvela.work_access.fulfil',
  input: workAccessInputs.activateInput,
  operation: activate,
});
