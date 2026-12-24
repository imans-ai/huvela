import { requirementsInputs, requirementsOf } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/me/requirements — the documents the viewer's own relationships need, each with its state. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requirementsInputs.myQuery,
  operation: requirementsOf,
});
