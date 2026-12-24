import { payrollEngagementsInputs, processorCodes } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/payroll/engagements/[engagementId]/codes — Processor Codes. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollEngagementsInputs.codesQuery,
  operation: processorCodes,
});
