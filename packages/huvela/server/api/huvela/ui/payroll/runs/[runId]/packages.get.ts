import { payrollRunsInputs, runPackages } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/runs/[runId]/packages — Hand-off Packages, dispatches and refusals. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.runRef,
  operation: runPackages,
});
