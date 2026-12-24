import { leavesInputs, openReturnCase } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/absences/[absenceId]/return-cases — opens a Return Case for the gap after a discharge. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.openReturnCaseInput,
  operation: openReturnCase,
});
