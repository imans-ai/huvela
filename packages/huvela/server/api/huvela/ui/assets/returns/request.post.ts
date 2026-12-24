import { requestReturn, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/returns/request — opens return lines for chosen Custodies. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.requestReturnInput,
  operation: requestReturn,
});
