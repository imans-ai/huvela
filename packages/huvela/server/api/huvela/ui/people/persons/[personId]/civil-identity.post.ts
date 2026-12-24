import { changeCivilIdentity, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/civil-identity — a Change or a Correction of the civil identity (send `If-Match` with the Person's version). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.changeCivilIdentityInput,
  operation: changeCivilIdentity,
});
