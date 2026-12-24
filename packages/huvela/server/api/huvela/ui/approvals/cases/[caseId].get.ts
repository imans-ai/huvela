import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, caseTrail } from '../../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/cases/[caseId] — one Approval Case with its trail and what the viewer may do. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.caseQuery,
  operation: caseTrail,
});
