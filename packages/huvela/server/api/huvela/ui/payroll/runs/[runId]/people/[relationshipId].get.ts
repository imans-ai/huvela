import { payrollRunsInputs, runPerson } from '../../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/runs/[runId]/people/[relationshipId] — one person in a run. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.runPersonRef,
  operation: runPerson,
});
