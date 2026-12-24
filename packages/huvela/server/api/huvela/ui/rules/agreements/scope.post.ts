import { defineHuvelaRoute } from '../../../../../kernel/http';
import { addAgreementScope, rulesInputs } from '../../../../../kernel/rules';

/** POST /api/huvela/ui/rules/agreements/scope — adds a scope line to an agreement (send `If-Match` with its version). */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.manage',
  input: rulesInputs.scopeInput,
  operation: addAgreementScope,
});
