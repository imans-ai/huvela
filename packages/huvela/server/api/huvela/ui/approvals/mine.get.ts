import { defineHuvelaRoute } from '../../../../kernel/http';
import { approvalsInputs, pendingApprovals } from '../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/mine — the approval steps waiting for the current person (a source of the Inbox). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.empty,
  operation: pendingApprovals,
});
