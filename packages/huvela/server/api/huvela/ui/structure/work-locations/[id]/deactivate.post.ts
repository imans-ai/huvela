import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { deactivateWorkLocation, structureInputs } from '../../../../../../kernel/structure';

/** POST /api/huvela/ui/structure/work-locations/[id]/deactivate — deactivates a Work Location from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.deactivation,
  operation: deactivateWorkLocation,
});
