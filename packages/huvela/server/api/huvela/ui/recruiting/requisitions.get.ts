import { requisitionsInputs, requisitions } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/requisitions — the requisitions inside the viewer's Grants. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.view',
  input: requisitionsInputs.listQuery,
  operation: requisitions,
});
