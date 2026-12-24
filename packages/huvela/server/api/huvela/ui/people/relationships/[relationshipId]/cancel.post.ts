import { cancelRelationship, relationshipsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/cancel — cancels a relationship that has not started, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsInputs.cancelInput,
  operation: cancelRelationship,
});
