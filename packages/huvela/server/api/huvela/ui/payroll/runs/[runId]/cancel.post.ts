import { cancelRun, payrollRunsInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/cancel — cancels a run not yet handed off (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollRunsInputs.reasonInput,
  operation: cancelRun,
});
