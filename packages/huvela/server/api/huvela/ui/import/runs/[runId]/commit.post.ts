import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { importInputs, commitRun } from '../../../../../../kernel/import';

/** POST /api/huvela/ui/import/runs/[runId]/commit — queues the all-or-nothing commit of a validated run (If-Match: the run version). */
export default defineHuvelaRoute({
  permission: 'huvela.import.commit',
  input: importInputs.runInput,
  operation: commitRun,
});
