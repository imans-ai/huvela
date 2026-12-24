import { defineHuvelaRoute } from '../../../../kernel/http';
import { observationsInputs, setReferencePerson } from '../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/reference-people — the signed-in person sets or revokes their Reference Person label on a competency. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: observationsInputs.referenceInput,
  operation: setReferencePerson,
});
