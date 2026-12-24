import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { importInputs, revertRun } from '../../../../../../kernel/import';

/** POST /api/huvela/ui/import/runs/[runId]/revert — undoes what a committed run created, while nothing else has touched it (If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.import.commit',
  input: importInputs.runInput,
  operation: revertRun,
});
