import { defineHuvelaRoute } from '../../../../../kernel/http';
import { accessInputs, searchUsers } from '../../../../../kernel/access';

/** GET /api/huvela/ui/access/users/search — one page of the Host Users Huvela has seen sign in, with their link and Grants, searched and filtered. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.userSearch,
  operation: searchUsers,
});
