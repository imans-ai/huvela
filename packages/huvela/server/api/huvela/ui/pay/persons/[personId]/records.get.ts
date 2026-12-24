import { payRecordsOf, payRecurringInputs } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/pay/persons/[personId]/records — recurring lines, authorisations, payment account and tax facts of a Person, for the Pay tab. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.view',
  input: payRecurringInputs.personRef,
  operation: payRecordsOf,
});
