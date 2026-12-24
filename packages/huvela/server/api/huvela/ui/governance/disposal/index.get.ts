import { governanceInputs, searchDisposal } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/disposal — the disposal batches. */
export default defineHuvelaRoute({
  permission: 'huvela.privacy.view',
  input: governanceInputs.batchesQuery,
  operation: searchDisposal,
});
