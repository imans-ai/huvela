import { decideLateInput, payrollLateInputSchemas } from '../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../kernel/http';

// The command checks the disposition-specific write capability and the subject's Grant.
export default defineHuvelaRoute({ permission: 'huvela.payroll.view', input: payrollLateInputSchemas.lateDecision, operation: decideLateInput });
