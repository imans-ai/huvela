import { payrollRunsInputs, refreshInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/refresh — pulls every source again into the working set. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollRunsInputs.runRef,
  operation: refreshInputs,
});
