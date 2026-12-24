import { payrollResultsInputs, receiveResult } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/results — receives the processor's statement files as the run's next Result Version. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.exchange',
  input: payrollResultsInputs.receiveInput,
  operation: receiveResult,
  status: 201,
});
