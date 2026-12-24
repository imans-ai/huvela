import { myStatement, payrollStatementsInputs } from '../../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/me/statements/[id] — one of my statements with its questions. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view_own',
  input: payrollStatementsInputs.statementRef,
  operation: myStatement,
});
