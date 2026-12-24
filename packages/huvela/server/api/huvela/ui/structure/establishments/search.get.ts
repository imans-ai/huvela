import { defineHuvelaRoute } from '../../../../../kernel/http';
import { searchEstablishments, structureInputs } from '../../../../../kernel/structure';

/** GET /api/huvela/ui/structure/establishments/search — the Establishments, searched, filtered and paged. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.establishmentSearch,
  operation: searchEstablishments,
});
