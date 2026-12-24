import { payrollStatementsInputs, withholdStatement } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/statements/[statementId]/withhold — keeps one ready statement back, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.publish',
  input: payrollStatementsInputs.withholdInput,
  operation: withholdStatement,
});
