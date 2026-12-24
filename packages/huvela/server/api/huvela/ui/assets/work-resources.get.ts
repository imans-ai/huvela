import { workResources, workAccessInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/work-resources — the Work Resources. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.request',
  input: workAccessInputs.resourcesQuery,
  operation: workResources,
});
