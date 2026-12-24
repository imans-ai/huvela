import { payrollStatementsInputs, recordPayment } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/payments — records proof of payment for the run or one person (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.exchange',
  input: payrollStatementsInputs.paymentInput,
  operation: recordPayment,
});
