import { payrollEngagementsInputs, saveEngagement } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** PATCH /api/huvela/ui/payroll/engagements/[engagementId] — changes a Processor Engagement (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.configure',
  input: payrollEngagementsInputs.engagementChange,
  operation: saveEngagement,
});
