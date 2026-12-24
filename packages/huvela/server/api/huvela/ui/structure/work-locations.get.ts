import { defineHuvelaRoute } from '../../../../kernel/http';
import { listWorkLocations, structureInputs } from '../../../../kernel/structure';

/** GET /api/huvela/ui/structure/work-locations — the Work Locations. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.workLocationsQuery,
  operation: listWorkLocations,
});
