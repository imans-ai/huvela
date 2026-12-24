import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveUnit, orgStructureInputs } from '../../../../../areas/org';

/** PATCH /api/huvela/ui/org/units/[id] — saves a version of a unit, a Change or a Correction (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.unitChange,
  operation: saveUnit,
});
