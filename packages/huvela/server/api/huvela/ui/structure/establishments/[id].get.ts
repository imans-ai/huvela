import { defineHuvelaRoute } from '../../../../../kernel/http';
import { getEstablishment, structureInputs } from '../../../../../kernel/structure';

/** GET /api/huvela/ui/structure/establishments/[id] — one Establishment with the history of its attributes. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.establishmentQuery,
  operation: getEstablishment,
});
