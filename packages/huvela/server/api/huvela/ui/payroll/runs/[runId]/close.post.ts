import { closeRun, payrollRunsInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/close — closes the run once its result, publication and payment allow it (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollRunsInputs.runRef,
  operation: closeRun,
});
