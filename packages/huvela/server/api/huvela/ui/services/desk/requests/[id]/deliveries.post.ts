import { recordDelivery, requestsInputs } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/services/desk/requests/[id]/deliveries — records how a Reply was given to the person (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.services.handle',
  input: requestsInputs.deliveryInput,
  operation: recordDelivery,
});
