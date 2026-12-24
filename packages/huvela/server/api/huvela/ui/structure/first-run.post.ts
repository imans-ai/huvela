import { defineHuvelaRoute } from '../../../../kernel/http';
import { firstRun, structureInputs } from '../../../../kernel/structure';

/** POST /api/huvela/ui/structure/first-run — the first Legal Entity and its head office, from a few answers. */
export default defineHuvelaRoute({
  permission: 'huvela.structure.manage',
  input: structureInputs.firstRunInput,
  operation: firstRun,
  status: 201,
});
