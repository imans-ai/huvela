import { lifecycleInputs, mergedInto } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/merged-into — the survivor an absorbed Person's id now resolves to. */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: lifecycleInputs.personParam,
  operation: mergedInto,
});
