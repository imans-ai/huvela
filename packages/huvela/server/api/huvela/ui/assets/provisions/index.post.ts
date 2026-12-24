import { addProvision, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/provisions — adds a Provision line by hand. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.addProvisionInput,
  operation: addProvision,
  status: 201,
});
