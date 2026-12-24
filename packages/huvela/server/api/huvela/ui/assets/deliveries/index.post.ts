import { recordDelivery, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/deliveries — records a Delivery with its term. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.manage',
  input: equipmentInputs.deliveryInput,
  operation: recordDelivery,
  status: 201,
});
