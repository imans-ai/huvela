import { equipmentSettings, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/settings — the grace period and shipping instructions. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.nothing,
  operation: equipmentSettings,
});
