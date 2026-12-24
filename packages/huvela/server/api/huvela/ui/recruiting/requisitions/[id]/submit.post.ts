import { requisitionsInputs, submitRequisition } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/requisitions/[id]/submit — submits a draft for approval. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_request',
  input: requisitionsInputs.byId,
  operation: submitRequisition,
});
