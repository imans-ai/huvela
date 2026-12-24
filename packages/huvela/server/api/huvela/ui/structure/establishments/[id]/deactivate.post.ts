import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { deactivateEstablishment, structureInputs } from '../../../../../../kernel/structure';

/** POST /api/huvela/ui/structure/establishments/[id]/deactivate — deactivates an Establishment from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.deactivation,
  operation: deactivateEstablishment,
});
