import { defineHuvelaRoute } from '../../../../../kernel/http';
import { importInputs, getRun } from '../../../../../kernel/import';

/** GET /api/huvela/ui/import/runs/[runId] — one Import Run: files, mapping, counts, failure, what its state allows. */
export default defineHuvelaRoute({
  permission: 'huvela.import.prepare',
  input: importInputs.runInput,
  operation: getRun,
});
