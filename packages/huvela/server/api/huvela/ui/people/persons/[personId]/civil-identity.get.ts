import { civilIdentity, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/civil-identity — the civil identity on a date, with its history. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: personsInputs.civilIdentityQuery,
  operation: civilIdentity,
});
