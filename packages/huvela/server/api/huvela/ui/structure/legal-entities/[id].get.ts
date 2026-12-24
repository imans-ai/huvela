import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getLegalEntity, structureInputs } from '../../../../../kernel/structure';

/** GET /api/huvela/ui/structure/legal-entities/[id] — one Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.byId,
  operation: getLegalEntity,
});
