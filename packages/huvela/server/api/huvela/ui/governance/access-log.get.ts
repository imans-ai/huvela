import { governanceInputs, listAccessLog } from '../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/governance/access-log — the access log, with a reason; the read is itself logged. */
export default defineHuvelaRoute({
  permission: 'huvela.audit.view',
  input: governanceInputs.accessLogQuery,
  operation: listAccessLog,
});
