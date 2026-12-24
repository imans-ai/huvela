import { accessLogFilters, governanceInputs } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/access-log/filters — the readers the access log's filter offers. */
export default defineHuvelaRoute({
  permission: 'huvela.audit.view',
  input: governanceInputs.nothing,
  operation: accessLogFilters,
});
