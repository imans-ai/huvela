import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { importInputs, previewRun } from '../../../../../../kernel/import';

/** GET /api/huvela/ui/import/runs/[runId]/preview — one page of staged rows of a sheet, projected by the viewer's Data Classes. */
export default defineHuvelaRoute({
  permission: 'huvela.import.prepare',
  input: importInputs.previewInput,
  operation: previewRun,
});
