import { authoriseRequisitionDirectly, requisitionsInputs } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/requisitions/[id]/authorise — authorises directly where approval is not required. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.requisitions_manage',
  input: requisitionsInputs.byId,
  operation: authoriseRequisitionDirectly,
});
