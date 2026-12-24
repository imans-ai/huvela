import { spaces, spacesInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/intranet/spaces — the Spaces the viewer reads, or (view=all) every Space for huvela.intranet.spaces_manage. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: spacesInputs.spacesQuery,
  operation: spaces,
});
