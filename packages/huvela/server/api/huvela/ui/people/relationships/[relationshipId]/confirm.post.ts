import { confirmRelationship, relationshipsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/confirm — confirms a draft as a direct HR hire (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsInputs.confirmInput,
  operation: confirmRelationship,
});
