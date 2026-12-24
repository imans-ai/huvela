import { withdrawRequest, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/requests/withdraw — withdraws a pending request. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.request',
  input: equipmentInputs.withdrawRequestInput,
  operation: withdrawRequest,
});
