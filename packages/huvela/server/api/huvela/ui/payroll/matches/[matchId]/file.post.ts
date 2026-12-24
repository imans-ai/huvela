import { heldFile, payrollResultsInputs } from '../../../../../../areas/payroll';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/payroll/matches/[matchId]/file — the held file, for the person working the queue (audited). */
export default defineHuvelaRoute({
  permission: 'huvela.payroll.exchange',
  input: payrollResultsInputs.matchRef,
  operation: heldFile,
});
