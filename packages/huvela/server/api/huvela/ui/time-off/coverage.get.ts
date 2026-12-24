import { coverage, requestsInputs } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/time-off/coverage — who else under the same manager is away in a range. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: requestsInputs.coverageQuery,
  operation: coverage,
});
