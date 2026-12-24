import { governanceInputs, processingRegistry } from '../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/governance/registry — the record of processing operations. */
export default defineHuvelaRoute({
  permission: 'huvela.privacy.view',
  input: governanceInputs.registryQuery,
  operation: processingRegistry,
});
