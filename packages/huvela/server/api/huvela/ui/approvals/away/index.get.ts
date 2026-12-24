import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, myAway } from '../../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/away — the viewer's scheduled or in-force away period, or none. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.empty,
  operation: myAway,
});
