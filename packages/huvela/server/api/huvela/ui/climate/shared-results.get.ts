import { defineHuvelaRoute } from '../../../../kernel/http';
import { mySharedResults, resultsInputs } from '../../../../areas/climate';

/** GET /api/huvela/ui/climate/shared-results — the viewer's Rounds: when results are promised and, once shared, the Organization total. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: resultsInputs.empty,
  operation: mySharedResults,
});
