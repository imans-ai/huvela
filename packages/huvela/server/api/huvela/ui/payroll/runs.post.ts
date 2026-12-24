import { openRun, payrollRunsInputs } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs — opens a Payroll Run. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollRunsInputs.openInput,
  operation: openRun,
  status: 201,
});
