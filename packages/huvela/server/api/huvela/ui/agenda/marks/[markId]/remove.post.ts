import { agendaInputs, unmarkItem } from '../../../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/agenda/marks/[markId]/remove — removes a mark with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.manage',
  input: agendaInputs.unmarkInput,
  operation: unmarkItem,
});
