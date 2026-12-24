import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, listCases } from '../../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/cases — the Organization's Approval Cases by state, blocked stages included. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.manage',
  input: approvalsInputs.casesQuery,
  operation: listCases,
});
