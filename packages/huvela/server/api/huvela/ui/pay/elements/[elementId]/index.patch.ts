import { payElementsInputs, saveElement } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PATCH /api/huvela/ui/pay/elements/[elementId] — changes or archives a Pay Element (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payElementsInputs.elementChange,
  operation: saveElement,
});
