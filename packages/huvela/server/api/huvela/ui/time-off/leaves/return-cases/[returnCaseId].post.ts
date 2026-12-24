import { leavesInputs, updateReturnCase } from '../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/return-cases/[returnCaseId] — moves a Return Case (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.updateReturnCaseInput,
  operation: updateReturnCase,
});
