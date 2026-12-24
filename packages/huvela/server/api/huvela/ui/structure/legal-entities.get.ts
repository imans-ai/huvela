import { defineHuvelaRoute } from '../../../../kernel/http';
import { listLegalEntities, structureInputs } from '../../../../kernel/structure';

/** GET /api/huvela/ui/structure/legal-entities — the Legal Entities, in use only unless `includeInactive=true`. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.listInput,
  operation: listLegalEntities,
});
