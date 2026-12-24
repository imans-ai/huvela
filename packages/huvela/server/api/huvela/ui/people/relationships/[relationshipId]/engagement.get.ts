import { engagementOf, relationshipsExternalInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/relationships/[relationshipId]/engagement — the External Party, supervisor and Contract Coordinator of a contract. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: relationshipsExternalInputs.engagementQuery,
  operation: engagementOf,
});
