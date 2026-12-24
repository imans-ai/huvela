import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getWorkLocation, structureInputs } from '../../../../../kernel/structure';

/** GET /api/huvela/ui/structure/work-locations/[id] — one Work Location. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.byId,
  operation: getWorkLocation,
});
