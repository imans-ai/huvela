import { defineHuvelaRoute } from '../../../../kernel/http';
import { recordIndividualAgreement, rulesInputs } from '../../../../kernel/rules';

/** POST /api/huvela/ui/rules/individual-agreements — records an individual agreement backed by an Acceptance. */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.manage',
  input: rulesInputs.individualInput,
  operation: recordIndividualAgreement,
});
