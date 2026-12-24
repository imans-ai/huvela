import { payrollRunsInputs, runBoard } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/payroll/runs — the run board. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.boardQuery,
  operation: runBoard,
});
