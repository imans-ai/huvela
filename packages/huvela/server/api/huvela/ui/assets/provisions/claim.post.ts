import { claimProvision, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/provisions/claim — takes a Provision line in the queue. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.claimProvisionInput,
  operation: claimProvision,
});
