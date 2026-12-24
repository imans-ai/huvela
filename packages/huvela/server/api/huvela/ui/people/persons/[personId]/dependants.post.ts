import { saveDependant, dependantsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/persons/[personId]/dependants — saves a Dependant as HR: a new one, or a change with `id` (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: dependantsInputs.saveDependantInput,
  operation: saveDependant,
});
