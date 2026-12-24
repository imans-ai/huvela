import { addIdentifier, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/identifiers — adds an identifier; a unique value another Person holds is a conflict. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.addIdentifierInput,
  operation: addIdentifier,
  status: 201,
});
