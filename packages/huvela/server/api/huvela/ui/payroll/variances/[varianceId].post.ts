import { decideVariance, payrollResultsInputs } from '../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/variances/[varianceId] — resolves a variance with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.prepare',
  input: payrollResultsInputs.varianceInput,
  operation: decideVariance,
});
