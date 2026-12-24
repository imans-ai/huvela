import { directoryInputs, orgChart } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/directory/chart — the org chart around a unit or a colleague, as of today. */
export default defineHuvelaRoute({
  permission: 'huvela.directory.view',
  input: directoryInputs.chartQuery,
  operation: orgChart,
});
