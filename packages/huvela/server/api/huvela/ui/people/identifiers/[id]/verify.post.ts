import { verifyIdentifier, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/identifiers/[id]/verify — records the identifier as verified now (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.identifierRef,
  operation: verifyIdentifier,
});
