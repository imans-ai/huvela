import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, endAway } from '../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/away/end — ends the viewer's away period (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.empty,
  operation: endAway,
});
