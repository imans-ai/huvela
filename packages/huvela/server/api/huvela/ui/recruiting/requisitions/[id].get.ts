import { requisition, requisitionsInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/requisitions/[id] — one requisition, with its revisions, Slots and actions. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_request',
  input: requisitionsInputs.byId,
  operation: requisition,
});
