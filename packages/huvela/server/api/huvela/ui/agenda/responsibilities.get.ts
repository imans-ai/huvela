import { agendaInputs, responsibilities } from '../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/agenda/responsibilities — the Responsibility Matrix of a Legal Entity on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.view',
  input: agendaInputs.responsibilitiesQuery,
  operation: responsibilities,
});
