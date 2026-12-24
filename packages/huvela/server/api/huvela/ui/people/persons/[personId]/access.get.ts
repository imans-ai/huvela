import { lifecycleInputs, personAccess } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/access — the Access tab: who reaches the Person today, and where the record stands. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: lifecycleInputs.personParam,
  operation: personAccess,
});
