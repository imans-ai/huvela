import { agendaInputs, organizationItems } from '../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/agenda/organization-items — the Organization's own items, optionally of one Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.view',
  input: agendaInputs.organizationItemsQuery,
  operation: organizationItems,
});
