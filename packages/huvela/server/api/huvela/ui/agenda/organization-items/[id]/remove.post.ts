import { agendaInputs, removeOrganizationItem } from '../../../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/agenda/organization-items/[id]/remove — removes an Organization item (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.manage',
  input: agendaInputs.removalInput,
  operation: removeOrganizationItem,
});
