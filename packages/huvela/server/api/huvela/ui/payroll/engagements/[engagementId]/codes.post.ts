import { payrollEngagementsInputs, saveProcessorCodes } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/engagements/[engagementId]/codes — sets Processor Codes from a date. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.configure',
  input: payrollEngagementsInputs.codesInput,
  operation: saveProcessorCodes,
});
