import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, caseCounts } from '../../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/cases/counts — the Organization's Approval Cases counted by segment: open, blocked, overdue, closed this month. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.manage',
  input: approvalsInputs.empty,
  operation: caseCounts,
});
