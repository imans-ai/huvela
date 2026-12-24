import { engagements, payrollEngagementsInputs } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/payroll/engagements — Processor Engagements. */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.view',
  input: payrollEngagementsInputs.engagementList,
  operation: engagements,
});
