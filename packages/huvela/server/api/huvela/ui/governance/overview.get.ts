import { governanceInputs, governanceOverview } from '../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/governance/overview — what needs attention in Governance. */
export default defineHuvelaRoute({
  permission: 'huvela.governance.view',
  input: governanceInputs.nothing,
  operation: governanceOverview,
});
