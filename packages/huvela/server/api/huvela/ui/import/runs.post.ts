import { defineHuvelaRoute } from '../../../../kernel/http';
import { importInputs, startRun } from '../../../../kernel/import';

/** POST /api/huvela/ui/import/runs — starts an Import Run from uploaded files (base64, one sheet per file). */
export default defineHuvelaRoute({
  permission: 'huvela.import.prepare',
  input: importInputs.startRunInput,
  operation: startRun,
  status: 201,
});
