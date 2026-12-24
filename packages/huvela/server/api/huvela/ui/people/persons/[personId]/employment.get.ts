import { employmentOf, relationshipsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/employment — the Person's relationships the viewer may see, with status, contract terms and their history. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: relationshipsInputs.employmentQuery,
  operation: employmentOf,
});
