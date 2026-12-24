import { confirmStatementMatch, payrollResultsInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/matches/[matchId] — confirms, assigns, quarantines or dismisses one returned file (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.exchange',
  input: payrollResultsInputs.matchInput,
  operation: confirmStatementMatch,
});
