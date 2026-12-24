import { payrollRunsInputs, submitRun } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/submit — freezes the candidate set and opens the Approval Case (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollRunsInputs.runRef,
  operation: submitRun,
});
