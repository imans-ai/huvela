import { payrollRunsInputs, runStatements } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/runs/[runId]/statements — the run's Pay Statements and payment evidence. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.runRef,
  operation: runStatements,
});
