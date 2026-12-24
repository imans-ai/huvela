import { identifiersOf, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/identifiers — the Person's identifiers, without values for a reader without `personal_identity`. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personsInputs.identifiersQuery,
  operation: identifiersOf,
});
