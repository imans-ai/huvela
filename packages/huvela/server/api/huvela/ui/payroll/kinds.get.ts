import { payrollRunsInputs, runKinds } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/payroll/kinds — the Run Kinds a Legal Entity may open. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollRunsInputs.kindsQuery,
  operation: runKinds,
});
