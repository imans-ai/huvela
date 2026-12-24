import { lifecycleInputs, mergePersons } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/merges — merges the absorbed Person into the survivor (`If-Match`: the absorbed Person's version). No inverse. */
export default defineHuvelaRoute({
  permission: 'huvela.people.merge',
  input: lifecycleInputs.mergeInput,
  operation: mergePersons,
});
