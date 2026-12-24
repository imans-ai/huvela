import { defineHuvelaRoute } from '../../../../../kernel/http';
import { changeLegalEntity, structureInputs } from '../../../../../kernel/structure';

/** PATCH /api/huvela/ui/structure/legal-entities/[id] — changes a Legal Entity (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.legalEntityChange,
  operation: changeLegalEntity,
});
