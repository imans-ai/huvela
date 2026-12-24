import { carryOver, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/returns/carry-over — carries a Custody over to another relationship. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.carryOverInput,
  operation: carryOver,
});
