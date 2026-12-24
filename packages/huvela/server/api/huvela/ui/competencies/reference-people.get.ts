import { defineHuvelaRoute } from '../../../../kernel/http';
import { observationsInputs, referencePeople } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/reference-people — who set the Reference Person label on a competency, alphabetical. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: observationsInputs.referencePeopleQuery,
  operation: referencePeople,
});
