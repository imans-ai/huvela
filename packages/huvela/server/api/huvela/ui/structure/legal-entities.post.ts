import { defineHuvelaRoute } from '../../../../kernel/http';
import { createLegalEntity, structureInputs } from '../../../../kernel/structure';

/** POST /api/huvela/ui/structure/legal-entities — creates a Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.legalEntityInput,
  operation: createLegalEntity,
  status: 201,
});
