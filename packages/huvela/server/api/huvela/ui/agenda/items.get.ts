import { agendaInputs, agendaItems } from '../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/agenda/items — the DP calendar for a window, filtered by Legal Entity, family, responsible and timing. */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.view',
  input: agendaInputs.itemsQuery,
  operation: agendaItems,
});
