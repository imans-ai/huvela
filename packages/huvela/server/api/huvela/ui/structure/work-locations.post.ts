import { defineHuvelaRoute } from '../../../../kernel/http';
import { createWorkLocation, structureInputs } from '../../../../kernel/structure';

/** POST /api/huvela/ui/structure/work-locations — creates a Work Location. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.workLocationInput,
  operation: createWorkLocation,
  status: 201,
});
