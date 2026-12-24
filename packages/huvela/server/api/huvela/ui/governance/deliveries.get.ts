import { governanceInputs, deliveryFailures } from '../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/governance/deliveries — the outbox deliveries given up on. */
export default defineHuvelaRoute({
  permission: 'huvela.audit.view',
  input: governanceInputs.deliveriesQuery,
  operation: deliveryFailures,
});
