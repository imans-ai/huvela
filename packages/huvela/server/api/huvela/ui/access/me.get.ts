import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, myAccess } from '../../../../kernel/access';

/** GET /api/huvela/ui/access/me — the viewer's own access, for the gate composable. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: accessInputs.none,
  operation: myAccess,
});
