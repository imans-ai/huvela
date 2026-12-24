import { agendaInputs, saveOrganizationItem } from '../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/agenda/organization-items — creates an Organization item, or changes one (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.manage',
  input: agendaInputs.organizationItemInput,
  operation: saveOrganizationItem,
});
