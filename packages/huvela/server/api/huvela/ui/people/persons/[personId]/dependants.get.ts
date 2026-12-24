import { dependantsOf, dependantsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/dependants — the Person's Dependants with their Designations (needs `personal_identity`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: dependantsInputs.personQuery,
  operation: dependantsOf,
});
