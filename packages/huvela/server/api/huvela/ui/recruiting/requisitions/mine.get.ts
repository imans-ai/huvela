import { myRequisitions, requisitionsInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/requisitions/mine — what the viewer asked for or leads, and what waits for their decision. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_request',
  input: requisitionsInputs.nothing,
  operation: myRequisitions,
});
