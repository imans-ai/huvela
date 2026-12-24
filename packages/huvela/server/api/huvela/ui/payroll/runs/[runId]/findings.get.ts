import { payrollRunsInputs, runFindings } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/runs/[runId]/findings — Payroll Findings, live or frozen. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.runRef,
  operation: runFindings,
});
