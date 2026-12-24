import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { importInputs, validateRun } from '../../../../../../kernel/import';

/** POST /api/huvela/ui/import/runs/[runId]/validate — queues the validation of the run (If-Match: the run version). */
export default defineHuvelaRoute({
  permission: 'huvela.import.prepare',
  input: importInputs.runInput,
  operation: validateRun,
});
