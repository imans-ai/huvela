import { payrollEngagementsInputs, saveEngagement } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/payroll/engagements — creates a Processor Engagement. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.configure',
  input: payrollEngagementsInputs.engagementInput,
  operation: saveEngagement,
  status: 201,
});
