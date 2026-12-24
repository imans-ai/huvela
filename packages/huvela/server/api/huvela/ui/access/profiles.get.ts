import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, listProfiles } from '../../../../kernel/access';

/** GET /api/huvela/ui/access/profiles — every Access Profile with its current version. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.none,
  operation: listProfiles,
});
