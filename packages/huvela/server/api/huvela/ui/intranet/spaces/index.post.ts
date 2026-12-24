import { saveSpace, spacesInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/spaces — creates a Rule-bound Space. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.spaces_manage',
  input: spacesInputs.createSpaceInput,
  operation: saveSpace,
  status: 201,
});
