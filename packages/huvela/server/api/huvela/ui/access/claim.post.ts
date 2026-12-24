import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, claimAdministrator } from '../../../../kernel/access';

/** POST /api/huvela/ui/access/claim — the first administrator claims the administrator profile, once. */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.none,
  operation: claimAdministrator,
  status: 201,
});
