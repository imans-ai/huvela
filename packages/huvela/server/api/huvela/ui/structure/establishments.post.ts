import { defineHuvelaRoute } from '../../../../kernel/http';
import { createEstablishment, structureInputs } from '../../../../kernel/structure';

/** POST /api/huvela/ui/structure/establishments — creates an Establishment. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.establishmentInput,
  operation: createEstablishment,
  status: 201,
});
