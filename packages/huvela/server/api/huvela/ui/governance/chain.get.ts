import { governanceInputs, verifyChain } from '../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/governance/chain — verifies the Evidence Chain. */
export default defineHuvelaRoute({
  permission: 'huvela.audit.view',
  input: governanceInputs.chainQuery,
  operation: verifyChain,
});
