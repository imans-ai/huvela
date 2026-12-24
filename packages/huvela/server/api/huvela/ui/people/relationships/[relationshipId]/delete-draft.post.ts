import { deleteDraftRelationship, lifecycleInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/delete-draft — deletes a draft never submitted, within 30 days, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: lifecycleInputs.deleteDraftInput,
  operation: deleteDraftRelationship,
});
