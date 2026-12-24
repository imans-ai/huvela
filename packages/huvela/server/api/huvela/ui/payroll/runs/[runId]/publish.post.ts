import { payrollStatementsInputs, publishStatements } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/publish — publishes the run's ready statements (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.publish',
  input: payrollStatementsInputs.publishInput,
  operation: publishStatements,
});
