import { saveEquipmentSettings, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/assets/settings — saves the grace period and shipping instructions. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.configure',
  input: equipmentInputs.settingsInput,
  operation: saveEquipmentSettings,
});
