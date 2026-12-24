import { defineHuvelaRoute } from '../../../../../kernel/http';
import { changeEstablishment, structureInputs } from '../../../../../kernel/structure';

/** PATCH /api/huvela/ui/structure/establishments/[id] — changes an Establishment from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.establishmentChange,
  operation: changeEstablishment,
});
