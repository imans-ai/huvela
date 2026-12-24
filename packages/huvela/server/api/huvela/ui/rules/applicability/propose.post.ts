import { defineHuvelaRoute } from '../../../../../kernel/http';
import { proposeApplicability, rulesInputs } from '../../../../../kernel/rules';

/** POST /api/huvela/ui/rules/applicability/propose — asks the Country Pack to propose whether an agreement applies. */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.manage',
  input: rulesInputs.proposeInput,
  operation: proposeApplicability,
});
