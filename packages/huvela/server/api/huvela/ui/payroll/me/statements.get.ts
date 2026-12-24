import { myStatements, payrollStatementsInputs } from '../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/me/statements — the signed-in Person's published statements. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view_own',
  input: payrollStatementsInputs.noInput,
  operation: myStatements,
});
