import { defineHuvelaRoute } from '../../../../../kernel/http';
import { confirmApplicability, rulesInputs } from '../../../../../kernel/rules';

/** POST /api/huvela/ui/rules/applicability/confirm — confirms Applicability Decisions, one or many at once. */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.confirm',
  input: rulesInputs.confirmInput,
  operation: confirmApplicability,
});
