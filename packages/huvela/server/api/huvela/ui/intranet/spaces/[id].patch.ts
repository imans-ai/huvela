import { saveSpace, spacesInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/intranet/spaces/[id] — edits a Rule-bound Space (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.spaces_manage',
  input: spacesInputs.updateSpaceInput,
  operation: saveSpace,
});
