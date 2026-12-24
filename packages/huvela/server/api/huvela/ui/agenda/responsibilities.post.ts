import { agendaInputs, setResponsibility } from '../../../../kernel/agenda';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/agenda/responsibilities — sets who answers for a family at a Legal Entity from a date (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.agenda.manage',
  input: agendaInputs.responsibilityInput,
  operation: setResponsibility,
});
