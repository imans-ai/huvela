import { governanceInputs, searchRegistry } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/registry/activities — the processing activities, searched, filtered and paged. */
export default defineHuvelaRoute({
  permission: 'huvela.privacy.view',
  input: governanceInputs.registryListQuery,
  operation: searchRegistry,
});
