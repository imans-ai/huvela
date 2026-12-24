import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, grantAccess } from '../../../../kernel/access';

/** POST /api/huvela/ui/access/grants — gives a Host User an Access Profile over a population. */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.grantInput,
  operation: grantAccess,
  status: 201,
});
