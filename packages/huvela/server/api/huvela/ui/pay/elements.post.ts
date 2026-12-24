import { payElementsInputs, saveElement } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/elements — creates a Pay Element. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payElementsInputs.elementInput,
  operation: saveElement,
  status: 201,
});
