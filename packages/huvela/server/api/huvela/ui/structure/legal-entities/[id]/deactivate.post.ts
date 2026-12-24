import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { deactivateLegalEntity, structureInputs } from '../../../../../../kernel/structure';

/** POST /api/huvela/ui/structure/legal-entities/[id]/deactivate — deactivates a Legal Entity from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.deactivation,
  operation: deactivateLegalEntity,
});
