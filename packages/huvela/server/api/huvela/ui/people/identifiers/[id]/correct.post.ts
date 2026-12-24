import { correctIdentifier, personsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/identifiers/[id]/correct — replaces a wrong value, keeping the wrong row (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.correctIdentifierInput,
  operation: correctIdentifier,
});
