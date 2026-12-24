import { defineHuvelaRoute } from '../../../../../kernel/http';
import { searchLegalEntities, structureInputs } from '../../../../../kernel/structure';

/** GET /api/huvela/ui/structure/legal-entities/search — the Legal Entities, searched, filtered and paged (a tax identifier with or without its mask). */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.legalEntitySearch,
  operation: searchLegalEntities,
});
