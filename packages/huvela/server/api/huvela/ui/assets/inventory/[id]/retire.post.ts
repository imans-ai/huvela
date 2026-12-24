import { retireAsset, equipmentInputs } from '../../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/assets/inventory/[id]/retire — retires an Asset nobody holds. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.retireInput,
  operation: retireAsset,
});
