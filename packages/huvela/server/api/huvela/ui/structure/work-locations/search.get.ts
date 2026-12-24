import { defineHuvelaRoute } from '../../../../../kernel/http';
import { searchWorkLocations, structureInputs } from '../../../../../kernel/structure';

/** GET /api/huvela/ui/structure/work-locations/search — the Work Locations, searched, filtered and paged. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.workLocationSearch,
  operation: searchWorkLocations,
});
