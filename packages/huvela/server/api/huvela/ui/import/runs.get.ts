import { defineHuvelaRoute } from '../../../../kernel/http';
import { importInputs, listRuns } from '../../../../kernel/import';

/** GET /api/huvela/ui/import/runs — the Import Runs, newest first, with state and counts. */
export default defineHuvelaRoute({
  permission: 'huvela.import.prepare',
  input: importInputs.listInput,
  operation: listRuns,
});
