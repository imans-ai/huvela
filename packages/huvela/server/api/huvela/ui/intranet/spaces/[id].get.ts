import { space, spacesInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/spaces/[id] — one Space. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: spacesInputs.spaceQuery,
  operation: space,
});
