import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { approvalsInputs, withdrawCase } from '../../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/cases/[caseId]/withdraw — withdraws an open case: its requester or a manager of approvals (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.withdrawInput,
  operation: withdrawCase,
});
