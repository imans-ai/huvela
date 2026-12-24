import { payElements, payElementsInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/elements — the Pay Elements, with a Legal Entity's classification on a date when one is named. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payElementsInputs.elementList,
  operation: payElements,
});
