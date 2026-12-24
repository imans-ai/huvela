import { saveKit, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/assets/kits — creates or changes a Kit. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.configure',
  input: equipmentInputs.kitInput,
  operation: saveKit,
});
