import { managementInputs, unitManagement } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/units/[unitId]/management — the head, the cover, the appointments and the members of a unit, for its page. */
export default defineHuvelaRoute({
  permission: 'huvela.org.view',
  input: managementInputs.unitManagementQuery,
  operation: unitManagement,
});
