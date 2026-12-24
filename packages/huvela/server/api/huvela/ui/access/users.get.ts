import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, listSeenUsers } from '../../../../kernel/access';

/** GET /api/huvela/ui/access/users — the Host Users Huvela has seen sign in, with their link and Grants. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.none,
  operation: listSeenUsers,
});
