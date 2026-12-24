import { defineHuvelaRoute } from '../../../../kernel/http';
import { approvalsInputs, searchApprovers } from '../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/people — people matching a name, to name a Substitute or reassign a step. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: approvalsInputs.searchInput,
  operation: searchApprovers,
});
