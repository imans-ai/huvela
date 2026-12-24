import { payrollInputsInputs, removeEntry } from '../../../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/runs/[runId]/entries/[entryId]/remove — removes an entry of an open run, with a reason. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollInputsInputs.entryRemoval,
  operation: removeEntry,
});
