import { requirementsInputs, requirementsOf } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/requirements — the documents the Person's relationships need, each with its state, as the viewer may see them. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: requirementsInputs.personQuery,
  operation: requirementsOf,
});
