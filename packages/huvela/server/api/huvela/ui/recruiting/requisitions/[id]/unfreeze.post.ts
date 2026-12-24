import { requisitionsInputs, unfreezeRequisition } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/requisitions/[id]/unfreeze — lifts a freeze. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_manage',
  input: requisitionsInputs.byId,
  operation: unfreezeRequisition,
});
