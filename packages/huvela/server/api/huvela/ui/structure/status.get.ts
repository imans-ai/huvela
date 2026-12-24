import { defineHuvelaRoute } from '../../../../kernel/http';
import { structureStatus, structureInputs } from '../../../../kernel/structure';

/** GET /api/huvela/ui/structure/status — whether the first run is due, and how many records are in use. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.view',
  input: structureInputs.nothing,
  operation: structureStatus,
});
