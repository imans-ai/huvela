import { listReorganizations, reorganizationsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/reorganizations — the Reorganization plans, newest first. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: reorganizationsInputs.listQuery,
  operation: listReorganizations,
});
