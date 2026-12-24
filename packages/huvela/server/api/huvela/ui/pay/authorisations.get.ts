import { authorisationList, payAuthorisationsInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/authorisations — the Deduction Authorisations the viewer reaches with payroll_restricted. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll_restricted.read',
  input: payAuthorisationsInputs.noInput,
  operation: authorisationList,
});
