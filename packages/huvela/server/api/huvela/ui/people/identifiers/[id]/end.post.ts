import { endIdentifier, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/identifiers/[id]/end — ends the identifier's validity on a day (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.endIdentifierInput,
  operation: endIdentifier,
});
