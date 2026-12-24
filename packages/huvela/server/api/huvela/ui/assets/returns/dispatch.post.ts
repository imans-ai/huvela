import { recordDispatch, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/returns/dispatch — records that an item was sent back, with its tracking reference. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.request',
  input: equipmentInputs.dispatchInput,
  operation: recordDispatch,
});
