import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, listRoutes } from '../../../../../kernel/approvals';

/** GET /api/huvela/ui/approvals/routes — every Request Type with its default route and its Route Variants' versions. */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.manage',
  input: approvalsInputs.empty,
  operation: listRoutes,
});
