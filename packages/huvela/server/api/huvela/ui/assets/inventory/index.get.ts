import { inventory, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/assets/inventory — the Assets matching the filters, with their holder. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.inventoryQuery,
  operation: inventory,
});
