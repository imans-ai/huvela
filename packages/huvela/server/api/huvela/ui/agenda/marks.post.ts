import { agendaInputs, markItem } from '../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/agenda/marks — marks an item of a non-authoritative source or of the Organization done or waived. */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.manage',
  input: agendaInputs.markInput,
  operation: markItem,
});
