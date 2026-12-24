import { payrollRunsInputs, runDetail } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/runs/[runId] — one run with its current Input Set summary. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.runRef,
  operation: runDetail,
});
