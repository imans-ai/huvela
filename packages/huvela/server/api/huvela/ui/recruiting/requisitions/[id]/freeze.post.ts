import { freezeRequisition, requisitionsInputs } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/requisitions/[id]/freeze — freezes an authorised requisition. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_manage',
  input: requisitionsInputs.withReason,
  operation: freezeRequisition,
});
