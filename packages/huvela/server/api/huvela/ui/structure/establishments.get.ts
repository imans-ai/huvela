import { defineHuvelaRoute } from '../../../../kernel/http';
import { listEstablishments, structureInputs } from '../../../../kernel/structure';

/** GET /api/huvela/ui/structure/establishments — the Establishments with their attributes on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.establishmentsQuery,
  operation: listEstablishments,
});
