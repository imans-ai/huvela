import { payrollHandoffInputs, recordDispatch } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/dispatches — records how the package left. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.exchange',
  input: payrollHandoffInputs.dispatchInput,
  operation: recordDispatch,
  status: 201,
});
