import { defineHuvelaRoute } from '../../../../../kernel/http';
import { accessInputs, getProfile } from '../../../../../kernel/access';

/** GET /api/huvela/ui/access/profiles/[id] — one Access Profile with every version. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.byId,
  operation: getProfile,
});
