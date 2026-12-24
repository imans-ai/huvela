import { myEquipment, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/mine — what I hold, returned, asked for and reported. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: equipmentInputs.nothing,
  operation: myEquipment,
});
