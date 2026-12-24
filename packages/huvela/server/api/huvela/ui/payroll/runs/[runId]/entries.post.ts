import { addEntry, payrollInputsInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/entries — adds a one-off entry to an open run. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollInputsInputs.entryInput,
  operation: addEntry,
  status: 201,
});
