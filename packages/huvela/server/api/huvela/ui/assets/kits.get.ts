import { kits, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/kits — the Kits. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.kitsQuery,
  operation: kits,
});
