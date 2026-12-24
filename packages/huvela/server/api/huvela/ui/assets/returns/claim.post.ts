import { claimReturnDue, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/returns/claim — takes a return line in the queue. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.claimReturnInput,
  operation: claimReturnDue,
});
