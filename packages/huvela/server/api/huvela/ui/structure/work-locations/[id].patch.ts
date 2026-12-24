import { defineHuvelaRoute } from '../../../../../kernel/http';
import { changeWorkLocation, structureInputs } from '../../../../../kernel/structure';

/** PATCH /api/huvela/ui/structure/work-locations/[id] — changes a Work Location (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.workLocationChange,
  operation: changeWorkLocation,
});
