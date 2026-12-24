import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { importInputs, mapColumns } from '../../../../../../kernel/import';

/** POST /api/huvela/ui/import/runs/[runId]/mapping — corrects the sheet and columns each file feeds (If-Match: the run version). */
export default defineHuvelaRoute({
  permission: 'huvela.import.prepare',
  input: importInputs.mapColumnsInput,
  operation: mapColumns,
});
