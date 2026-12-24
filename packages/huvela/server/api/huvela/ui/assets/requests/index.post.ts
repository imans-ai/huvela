import { requestItem, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/requests — asks for an item. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.request',
  input: equipmentInputs.requestItemInput,
  operation: requestItem,
  status: 201,
});
