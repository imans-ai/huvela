import { governanceInputs, listAuditTrail } from '../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/governance/audit — the audit trail, filtered by actor, subject and period. */
export default defineHuvelaRoute({
  permission: 'huvela.audit.view',
  input: governanceInputs.auditQuery,
  operation: listAuditTrail,
});
