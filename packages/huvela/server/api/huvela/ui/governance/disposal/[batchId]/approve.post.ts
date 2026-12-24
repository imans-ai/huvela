import { governanceInputs, approveDisposal } from '../../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/governance/disposal/[batchId]/approve — approves a proposed batch (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.disposal.approve',
  input: governanceInputs.approveInput,
  operation: approveDisposal,
});
