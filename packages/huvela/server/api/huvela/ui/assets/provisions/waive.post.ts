import { waiveProvision, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/provisions/waive — closes a Provision line without delivering it. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.waiveInput,
  operation: waiveProvision,
});
