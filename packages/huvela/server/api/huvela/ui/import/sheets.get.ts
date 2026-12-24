import { defineHuvelaRoute } from '../../../../kernel/http';
import { importInputs, listSheets } from '../../../../kernel/import';

/** GET /api/huvela/ui/import/sheets — the sheets this Organization may import, with their columns (templates, mapping). */
export default defineHuvelaRoute({
  permission: 'huvela.import.prepare',
  input: importInputs.nothing,
  operation: listSheets,
});
