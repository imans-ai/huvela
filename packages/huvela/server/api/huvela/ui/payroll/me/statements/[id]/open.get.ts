import { openMyStatement, payrollStatementsInputs } from '../../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/me/statements/[id]/open — a short-lived, logged Read Link to one of my statements. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view_own',
  input: payrollStatementsInputs.statementRef,
  operation: openMyStatement,
});
