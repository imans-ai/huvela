import { auditTrailFilters, governanceInputs } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/audit/filters — the actors and actions the audit trail's filters offer. */
export default defineHuvelaRoute({
  permission: 'huvela.audit.view',
  input: governanceInputs.nothing,
  operation: auditTrailFilters,
});
