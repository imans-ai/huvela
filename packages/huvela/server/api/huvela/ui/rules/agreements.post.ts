import { defineHuvelaRoute } from '../../../../kernel/http';
import { registerAgreement, rulesInputs } from '../../../../kernel/rules';

/** POST /api/huvela/ui/rules/agreements — registers a Collective Agreement, an addendum or a renewal (send an idempotency key). */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.manage',
  input: rulesInputs.agreementInput,
  operation: registerAgreement,
});
