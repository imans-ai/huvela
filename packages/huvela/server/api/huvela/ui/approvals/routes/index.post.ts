import { defineHuvelaRoute } from '../../../../../kernel/http';
import { approvalsInputs, publishRouteVariant } from '../../../../../kernel/approvals';

/** POST /api/huvela/ui/approvals/routes — publishes a new immutable version of a Route Variant (send `If-Match`, 0 for a new variant). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.manage',
  input: approvalsInputs.publishInput,
  operation: publishRouteVariant,
  status: 201,
});
