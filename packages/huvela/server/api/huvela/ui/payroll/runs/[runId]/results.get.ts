import { payrollRunsInputs, runResults } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/runs/[runId]/results — the run's Result Versions with the matching queue and the variances. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.runRef,
  operation: runResults,
});
