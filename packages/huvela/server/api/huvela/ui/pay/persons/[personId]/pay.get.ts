import { payBaseInputs, payOf } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/pay/persons/[personId]/pay — the Person Record tab Pay: base pay of the relationships the viewer reaches, with history. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payBaseInputs.personRef,
  operation: payOf,
});
