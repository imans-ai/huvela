import { asset, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/assets/inventory/[id] — one Asset with its Custody history. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.byId,
  operation: asset,
});
