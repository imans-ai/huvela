import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { accessInputs, retireProfile } from '../../../../../../kernel/access';

/** POST /api/huvela/ui/access/profiles/[id]/retire — retires a profile of the Organization's own (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.byId,
  operation: retireProfile,
});
