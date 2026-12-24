import { requestAccess, workAccessInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/work-access — asks for access to a Work Resource. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.request',
  input: workAccessInputs.requestAccessInput,
  operation: requestAccess,
  status: 201,
});
